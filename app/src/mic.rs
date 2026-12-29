//! The radio's microphone (ui/src/lib/radio.svelte.js), open only while a talk key is held.
//!
//! Not the web view's `getUserMedia`: Chromium opens every microphone as an `AudioCategory_Communications`
//! stream, and its echo canceller asks for call processing on top, so Windows and headset drivers went into
//! call mode and everything the player heard got worse. This is a plain shared-mode stream. A Bluetooth
//! headset's own microphone still drops the headset to call quality (Bluetooth can't do both), but
//! only while its owner talks.

use serde::Serialize;
use tauri::ipc::{Channel, Response};

#[derive(Serialize)]
pub struct Microphone {
    id: String,
    name: String,
}

/// Microphones to choose from; the system's default isn't listed on its own.
#[tauri::command]
pub async fn mic_devices() -> Vec<Microphone> {
    tauri::async_runtime::spawn_blocking(native::devices)
        .await
        .unwrap_or_default()
}

/// Opens `device` (empty, or gone: the system's default) and answers its sample rate once it runs. `sound`
/// then gets mono f32 samples about every 20 ms, and an empty message if the microphone is lost.
/// Whatever was open before is closed. `turn` numbers the openings for `mic_close`.
#[tauri::command]
pub async fn mic_open(turn: u32, device: String, sound: Channel<Response>) -> Result<u32, String> {
    native::open(turn, device, move |samples| {
        let bytes = samples.iter().flat_map(|sample| sample.to_le_bytes());
        let _ = sound.send(Response::new(bytes.collect::<Vec<u8>>()));
    })
    .await
}

/// Closes opening `turn`, and no later one: commands may overtake each other.
#[tauri::command]
pub fn mic_close(turn: u32) {
    native::close(turn);
}

#[cfg(windows)]
mod native {
    use super::Microphone;
    use cpal::{
        ErrorKind, SampleFormat,
        traits::{DeviceTrait, HostTrait, StreamTrait},
    };
    use std::sync::{Arc, Mutex, mpsc};
    use tokio::sync::oneshot;

    /// Dropping this ends the thread that holds the open stream.
    static OPEN: Mutex<Option<(u32, mpsc::Sender<()>)>> = Mutex::new(None);

    pub fn devices() -> Vec<Microphone> {
        let Ok(devices) = cpal::default_host().input_devices() else {
            return Vec::new();
        };
        devices
            .filter_map(|device| {
                Some(Microphone {
                    id: device.id().ok()?.to_string(),
                    name: device.to_string(),
                })
            })
            .collect()
    }

    pub fn close(turn: u32) {
        OPEN.lock()
            .expect("microphone")
            .take_if(|(open, _)| *open == turn);
    }

    pub async fn open(
        turn: u32,
        device: String,
        hear: impl Fn(&[f32]) + Send + Sync + 'static,
    ) -> Result<u32, String> {
        let (stop, stopped) = mpsc::channel::<()>();
        *OPEN.lock().expect("microphone") = Some((turn, stop));
        let (ready, started) = oneshot::channel();
        // Streams stay on the thread that opened them.
        std::thread::spawn(move || match start(&device, Arc::new(hear)) {
            Ok((stream, rate)) => {
                let _ = ready.send(Ok(rate));
                let _ = stopped.recv(); // until `close`, or the next `open`
                drop(stream);
            }
            Err(error) => {
                let _ = ready.send(Err(match error.kind() {
                    ErrorKind::PermissionDenied => "Windows blocks the microphone: Settings > Privacy > Microphone > Let desktop apps access it.".into(),
                    ErrorKind::DeviceNotAvailable => "No microphone found.".into(),
                    _ => format!("The microphone didn't open: {error}"),
                }));
            }
        });
        started
            .await
            .unwrap_or_else(|_| Err("The microphone didn't open.".into()))
    }

    fn start(
        id: &str,
        hear: Arc<impl Fn(&[f32]) + Send + Sync + 'static>,
    ) -> Result<(cpal::Stream, u32), cpal::Error> {
        let host = cpal::default_host();
        let device = id
            .parse()
            .ok()
            .and_then(|id| host.device_by_id(&id))
            .or_else(|| host.default_input_device())
            .ok_or(ErrorKind::DeviceNotAvailable)?;
        let config = device.default_input_config()?;
        let (rate, channels) = (config.sample_rate(), usize::from(config.channels()).max(1));
        let lost = hear.clone();
        let mut mono = Vec::new();
        let stream = device.build_input_stream_raw(
            config.config(),
            config.sample_format(),
            move |data, _| {
                match data.sample_format() {
                    SampleFormat::F32 => mix(data.as_slice(), channels, |one: f32| one, &mut mono),
                    SampleFormat::I16 => mix(
                        data.as_slice(),
                        channels,
                        |one: i16| f32::from(one) / 32_768.,
                        &mut mono,
                    ),
                    SampleFormat::I32 => mix(
                        data.as_slice(),
                        channels,
                        |one: i32| one as f32 / 2_147_483_648.,
                        &mut mono,
                    ),
                    _ => {} // Windows mixes in f32; the others are for odd drivers
                }
                if mono.len() >= rate as usize / 50 {
                    hear(&mono);
                    mono.clear();
                }
            },
            move |error| {
                // Following the default to another device is fine; anything else ends the talking.
                if !matches!(error.kind(), ErrorKind::DeviceChanged | ErrorKind::Xrun) {
                    eprintln!("microphone: {error}");
                    lost(&[]);
                }
            },
            None,
        )?;
        stream.play()?;
        Ok((stream, rate))
    }

    /// Interleaved samples to mono, averaged.
    pub(super) fn mix<T: Copy>(
        data: Option<&[T]>,
        channels: usize,
        float: impl Fn(T) -> f32,
        out: &mut Vec<f32>,
    ) {
        out.extend(
            data.unwrap_or_default()
                .chunks_exact(channels)
                .map(|frame| frame.iter().map(|&one| float(one)).sum::<f32>() / channels as f32),
        );
    }
}

// ponytail: Windows only, like the game. Linux listens; talking there needs ALSA in the build.
#[cfg(not(windows))]
mod native {
    pub fn devices() -> Vec<super::Microphone> {
        Vec::new()
    }
    pub fn close(_: u32) {}
    pub async fn open(
        _: u32,
        _: String,
        _: impl Fn(&[f32]) + Send + Sync + 'static,
    ) -> Result<u32, String> {
        Err("Talking works on Windows only for now. You can listen.".into())
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::native;
    use std::{
        sync::{Arc, Mutex},
        time::{Duration, Instant},
    };

    #[test]
    fn channels_mix_to_mono() {
        let mut out = Vec::new();
        native::mix(Some(&[1.0_f32, 0., 0.5, 0.5]), 2, |one| one, &mut out);
        native::mix(
            Some(&[-32_768_i16]),
            1,
            |one| f32::from(one) / 32_768.,
            &mut out,
        );
        assert_eq!(out, [0.5, 0.5, -1.]);
    }

    /// Opens this PC's microphone for a second: `cargo test -p starwing real_mic -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore = "opens the microphone"]
    async fn real_mic() {
        for device in native::devices() {
            println!("{} | {}", device.name, device.id);
        }
        // The first one wakes the device; the later ones are what every key press costs.
        for turn in 0..4 {
            let heard = Arc::new(Mutex::new((0, None)));
            let count = heard.clone();
            let asked = Instant::now();
            let rate = native::open(turn, String::new(), move |samples| {
                let mut heard = count.lock().unwrap();
                heard.0 += samples.len();
                heard.1.get_or_insert(Instant::now());
            })
            .await
            .unwrap();
            let opened = asked.elapsed();
            tokio::time::sleep(Duration::from_millis(700)).await;
            native::close(turn + 1); // another turn's: changes nothing
            tokio::time::sleep(Duration::from_millis(100)).await;
            native::close(turn);
            tokio::time::sleep(Duration::from_millis(200)).await;
            let (samples, first) = *heard.lock().unwrap();
            let first = first.unwrap() - asked;
            println!(
                "{rate} Hz, open after {opened:?}, first sound after {first:?}, {samples} samples"
            );
            assert!(samples > rate as usize / 2);
            tokio::time::sleep(Duration::from_millis(200)).await;
            assert_eq!(heard.lock().unwrap().0, samples, "still open after close");
        }
    }
}
