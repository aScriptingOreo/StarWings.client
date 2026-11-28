//! Shard ping: the round trip from this PC to the cloud region the shard runs in.
//!
//! The game reports neither ping nor server performance, and its servers drop ICMP and
//! TCP probes. But Game.log names the server (`gamelog::LogIntel::server`), Google publishes
//! which region every Cloud IP belongs to, and each region has an API endpoint that answers
//! from inside the region. A request on a warm connection to that endpoint travels the same
//! way as game traffic (your ISP → Google's edge → Google's backbone → the region), plus a
//! few milliseconds of processing. Checked from one PC (Nov 2026): São Paulo 51 ms vs 47 ms
//! to the nearest Google edge, us-east4 165 ms, australia-southeast1 352 ms.
use crate::gamelog::LogIntel;
use serde::Deserialize;
use std::{net::Ipv4Addr, time::Duration};
use tokio::{
    sync::watch,
    time::{Instant, sleep},
};

/// Google Cloud's published IP ranges, by region.
const RANGES: &str = "https://www.gstatic.com/ipranges/cloud.json";
/// How often to measure while connected to a shard.
const EVERY: Duration = Duration::from_secs(30);
/// Warm round trips per measurement; the fastest one counts (queues only add delay).
const SAMPLES: usize = 3;

/// Publishes the shard ping in milliseconds, or `None` when not on a shard or unmeasurable.
pub async fn run(intel: watch::Receiver<LogIntel>, output: watch::Sender<Option<u32>>) {
    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
    else {
        return;
    };
    let mut regions: Option<Regions> = None;
    let mut last: Option<(Ipv4Addr, Instant)> = None;
    loop {
        let server = intel.borrow().server;
        let due = match (server, last) {
            (None, _) => {
                last = None;
                output.send_if_modified(|ping| ping.take().is_some());
                false
            }
            (Some(server), Some((measured, at))) => server != measured || at.elapsed() >= EVERY,
            (Some(_), None) => true,
        };
        if let (true, Some(server)) = (due, server) {
            if regions.is_none() {
                regions = Regions::fetch(&client).await;
            }
            let region = regions.as_ref().and_then(|regions| regions.of(server));
            let ping = match region {
                Some(region) => measure(&client, region).await,
                None => None,
            };
            output.send_if_modified(|current| std::mem::replace(current, ping) != ping);
            last = Some((server, Instant::now()));
        }
        sleep(Duration::from_secs(1)).await;
    }
}

/// Fastest of a few warm round trips to `region`'s endpoint, rounded to 5 ms so jitter
/// doesn't cost wing messages.
async fn measure(client: &reqwest::Client, region: &str) -> Option<u32> {
    // Any answer will do: an unauthenticated request gets a 403 from inside the region.
    let url = format!("https://{region}-pubsub.googleapis.com/v1/projects/starwing/topics");
    let mut best: Option<Duration> = None;
    // The first request also opens the connection (TCP + TLS), so it doesn't count.
    for attempt in 0..=SAMPLES {
        let start = Instant::now();
        let response = client.get(&url).send().await.ok()?;
        let elapsed = start.elapsed();
        // Reading the body lets the connection be reused for the next sample.
        let _ = response.bytes().await;
        if attempt > 0 {
            best = Some(best.map_or(elapsed, |best| best.min(elapsed)));
        }
    }
    let ms = best?.as_millis().min(9_995) as u32;
    Some((ms + 2) / 5 * 5)
}

/// IPv4 ranges and the region each belongs to.
// ponytail: IPv4 only; the game's replicants have been IPv4 in every log seen so far.
struct Regions(Vec<(u32, u32, String)>);

impl Regions {
    async fn fetch(client: &reqwest::Client) -> Option<Self> {
        let text = client.get(RANGES).send().await.ok()?.text().await.ok()?;
        Self::parse(&text)
    }

    fn parse(json: &str) -> Option<Self> {
        #[derive(Deserialize)]
        struct File {
            prefixes: Vec<Prefix>,
        }
        #[derive(Deserialize)]
        #[serde(rename_all = "camelCase")]
        struct Prefix {
            ipv4_prefix: Option<String>,
            scope: String,
        }
        let file: File = serde_json::from_str(json).ok()?;
        let ranges = file
            .prefixes
            .into_iter()
            .filter(|prefix| valid_region(&prefix.scope))
            .filter_map(|prefix| {
                let text = prefix.ipv4_prefix?;
                let (address, bits) = text.split_once('/')?;
                let address: Ipv4Addr = address.parse().ok()?;
                let bits: u32 = bits.parse().ok().filter(|bits| *bits <= 32)?;
                let mask = u32::MAX.checked_shl(32 - bits).unwrap_or(0);
                Some((u32::from(address) & mask, mask, prefix.scope))
            })
            .collect::<Vec<_>>();
        (!ranges.is_empty()).then_some(Self(ranges))
    }

    /// The region of the most specific range holding `address`.
    fn of(&self, address: Ipv4Addr) -> Option<&str> {
        let address = u32::from(address);
        self.0
            .iter()
            .filter(|(network, mask, _)| address & mask == *network)
            .max_by_key(|(_, mask, _)| mask.count_ones())
            .map(|(_, _, region)| region.as_str())
    }
}

/// Region names go into a host name, so only `us-east4`-style names are used.
fn valid_region(region: &str) -> bool {
    (3..=32).contains(&region.len())
        && region
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
        && !region.starts_with('-')
        && !region.ends_with('-')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn servers_map_to_their_region_by_the_most_specific_range() {
        let regions = Regions::parse(
            r#"{ "syncToken": "1", "prefixes": [
                { "ipv4Prefix": "136.70.128.0/17", "service": "Google Cloud", "scope": "us-east4" },
                { "ipv4Prefix": "136.64.0.0/10", "service": "Google Cloud", "scope": "us-central1" },
                { "ipv6Prefix": "2600:1900::/35", "service": "Google Cloud", "scope": "us-east4" },
                { "ipv4Prefix": "35.199.0.0/18", "service": "Google Cloud", "scope": "us-east4" },
                { "ipv4Prefix": "10.0.0.0/8", "service": "Google Cloud", "scope": "evil.example/x" }
            ] }"#,
        )
        .expect("ranges parse");
        let region = |ip: &str| regions.of(ip.parse().unwrap());
        assert_eq!(region("136.70.187.74"), Some("us-east4"));
        assert_eq!(region("136.65.1.1"), Some("us-central1"));
        assert_eq!(region("35.199.61.237"), Some("us-east4"));
        assert_eq!(
            region("10.1.2.3"),
            None,
            "a region that isn't a host name is skipped"
        );
        assert_eq!(region("1.1.1.1"), None);
        assert!(Regions::parse("{}").is_none());
    }

    /// `cargo test -p starwing-core live_ping -- --ignored --nocapture` measures from this PC.
    /// `STARWING_SHARD_IP` picks the server (a replicant address from Game.log).
    #[tokio::test]
    #[ignore]
    async fn live_ping() {
        let client = reqwest::Client::new();
        let regions = Regions::fetch(&client).await.expect("Google Cloud ranges");
        let server = std::env::var("STARWING_SHARD_IP")
            .unwrap_or_else(|_| "136.70.187.74".into())
            .parse()
            .expect("an IPv4 address");
        let region = regions.of(server).expect("a Google Cloud address");
        let ping = measure(&client, region).await;
        println!("{server} is in {region}: {ping:?} ms");
        assert!(ping.is_some());
    }
}
