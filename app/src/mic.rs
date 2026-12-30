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

/// Opens `device` (empty, or gone: the system's default) and answers the sample rate of what it sends once
/// it runs: with `denoise`, 48 kHz with the noise taken out (`Clean`). `sound`
/// then gets mono f32 samples about every 20 ms, and an empty message if the microphone is lost.
/// Whatever was open before is closed. `turn` numbers the openings for `mic_close`.
#[tauri::command]
pub async fn mic_open(
    turn: u32,
    device: String,
    denoise: bool,
    sound: Channel<Response>,
) -> Result<u32, String> {
    native::open(turn, device, denoise, move |samples| {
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

/// The web view only names speakers to a page that may use the microphone. Allowed up front, so nobody has to
/// open one (or be on a frequency) before they can choose.
#[cfg(windows)]
pub fn name_speakers(window: &tauri::WebviewWindow) {
    use webview2_com::{Microsoft::Web::WebView2::Win32::*, SetPermissionStateCompletedHandler};
    use windows_core::{HSTRING, Interface, Result};
    let Ok(origin) = window.url().map(|url| url.origin().ascii_serialization()) else {
        return;
    };
    let _ = window.with_webview(move |view| {
        let allow = || -> Result<()> {
            // SAFETY: plain COM calls, on the thread that owns the web view.
            unsafe {
                let profile = view.controller().CoreWebView2()?;
                let profile = profile.cast::<ICoreWebView2_13>()?.Profile()?;
                profile.cast::<ICoreWebView2Profile4>()?.SetPermissionState(
                    COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
                    &HSTRING::from(origin),
                    COREWEBVIEW2_PERMISSION_STATE_ALLOW,
                    &SetPermissionStateCompletedHandler::create(Box::new(|_| Ok(()))),
                )
            }
        };
        // An older WebView2: the page's CHOOSE button asks for it instead.
        if let Err(error) = allow() {
            eprintln!("speaker names: {error}");
        }
    });
}

/// Speakers to choose from on Linux, whose web view can't name or switch them. The one chosen
/// (`settings.speakers`) is handed to the sound server at the next start, by `use_speakers`.
#[tauri::command]
pub async fn speaker_devices() -> Vec<Microphone> {
    tauri::async_runtime::spawn_blocking(native::speakers)
        .await
        .unwrap_or_default()
}

/// Before any thread or window exists: the web view's own process takes its speakers from here.
#[cfg(target_os = "linux")]
pub fn use_speakers() {
    // Where `app_config_dir` will be; there is no app to ask yet.
    let config = std::env::var_os("XDG_CONFIG_HOME")
        .map(std::path::PathBuf::from)
        .or_else(|| Some(std::path::PathBuf::from(std::env::var_os("HOME")?).join(".config")));
    let settings = config
        .and_then(|dir| std::fs::read(dir.join("dev.starwing.desktop/settings.json")).ok())
        .and_then(|text| serde_json::from_slice::<serde_json::Value>(&text).ok());
    if let Some(name) = settings.as_ref().and_then(|all| all["speakers"].as_str())
        && !name.is_empty()
    {
        // SAFETY: called first thing in `main`, nothing else runs yet.
        unsafe { std::env::set_var("PULSE_SINK", name) };
    }
}

mod native {
    use super::{Microphone, clean::Clean};
    use cpal::{
        BufferSize, ErrorKind, SampleFormat, StreamConfig,
        traits::{DeviceTrait, HostTrait, StreamTrait},
    };
    use std::sync::{Arc, Mutex, mpsc};
    use tokio::sync::oneshot;

    /// Dropping this ends the thread that holds the open stream.
    static OPEN: Mutex<Option<(u32, mpsc::Sender<()>)>> = Mutex::new(None);

    /// How the ids of PulseAudio's devices start.
    const PULSE: &str = "pulseaudio:";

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
            // What PulseAudio plays, offered as something to record.
            .filter(|one| !one.id.ends_with(".monitor"))
            .collect()
    }

    /// Only those of PulseAudio (or PipeWire, which speaks it): `PULSE_SINK` takes their names.
    pub fn speakers() -> Vec<Microphone> {
        let Ok(devices) = cpal::default_host().output_devices() else {
            return Vec::new();
        };
        devices
            .filter_map(|device| {
                Some(Microphone {
                    id: device.id().ok()?.to_string().strip_prefix(PULSE)?.into(),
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
        denoise: bool,
        hear: impl Fn(&[f32]) + Send + Sync + 'static,
    ) -> Result<u32, String> {
        let (stop, stopped) = mpsc::channel::<()>();
        *OPEN.lock().expect("microphone") = Some((turn, stop));
        let (ready, started) = oneshot::channel();
        // Streams stay on the thread that opened them.
        std::thread::spawn(move || match start(&device, denoise, Arc::new(hear)) {
            Ok((stream, rate)) => {
                let _ = ready.send(Ok(rate));
                let _ = stopped.recv(); // until `close`, or the next `open`
                drop(stream);
            }
            Err(error) => {
                let _ = ready.send(Err(match error.kind() {
                    ErrorKind::PermissionDenied if cfg!(windows) => "Windows blocks the microphone: Settings > Privacy > Microphone > Let desktop apps access it.".into(),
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
        denoise: bool,
        hear: Arc<impl Fn(&[f32]) + Send + Sync + 'static>,
    ) -> Result<(cpal::Stream, u32), cpal::Error> {
        let host = cpal::default_host();
        let device = id
            .parse()
            .ok()
            .and_then(|id| host.device_by_id(&id))
            .or_else(|| host.default_input_device())
            .ok_or(ErrorKind::DeviceNotAvailable)?;
        let (config, format) = if device.id()?.to_string().starts_with(PULSE) {
            // The sound server converts to whatever is asked for, and sends big late pieces unless told.
            let config = StreamConfig {
                channels: 1,
                sample_rate: 48_000,
                buffer_size: BufferSize::Fixed(960),
            };
            (config, SampleFormat::F32)
        } else {
            let config = device.default_input_config()?;
            (config.config(), config.sample_format())
        };
        let (rate, channels) = (config.sample_rate, usize::from(config.channels).max(1));
        let lost = hear.clone();
        let mut mono = Vec::new();
        let mut clean = denoise.then(|| Clean::new(rate));
        let stream = device.build_input_stream_raw(
            config,
            format,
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
                    match &mut clean {
                        // An empty message means the microphone is gone: never send one here.
                        Some(clean) => {
                            let out = clean.run(&mono);
                            if !out.is_empty() {
                                hear(&out);
                            }
                        }
                        None => hear(&mono),
                    }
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
        Ok((stream, if denoise { super::clean::RATE } else { rate }))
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

/// Noise suppression for what's said (RNNoise: fans, keyboards, hiss). It works on 480 samples at 48 kHz, so
/// other microphones are resampled to that first.
mod clean {
    use nnnoiseless::DenoiseState;
    pub const RATE: u32 = 48_000;
    const FRAME: usize = DenoiseState::FRAME_SIZE;
    const HALF: usize = 16; // samples either side that make a resampled one

    pub struct Clean {
        state: Box<DenoiseState<'static>>,
        /// Input samples per output sample.
        step: f64,
        raw: Vec<f32>,
        /// Where in `raw` the next sample lies.
        at: f64,
        held: Vec<f32>,
        first: bool,
    }

    impl Clean {
        pub fn new(rate: u32) -> Self {
            Clean {
                state: DenoiseState::new(),
                step: f64::from(rate) / f64::from(RATE),
                raw: vec![0.; HALF - 1],
                at: (HALF - 1) as f64,
                held: Vec::new(),
                first: true,
            }
        }

        /// What is ready of `samples` and those before them.
        pub fn run(&mut self, samples: &[f32]) -> Vec<f32> {
            self.raw.extend_from_slice(samples);
            // Each sample from those around its spot, weighed by a windowed sinc; going down, the sinc also
            // takes out what the new rate can't hold.
            let cut = self.step.recip().min(1.);
            while (self.at as usize) + HALF < self.raw.len() {
                let (i, t) = (self.at as usize, self.at.fract());
                let (mut sum, mut all) = (0., 0.);
                for (near, &one) in self.raw[i + 1 - HALF..=i + HALF].iter().enumerate() {
                    let far = near as f64 + 1. - HALF as f64 - t;
                    let turn = std::f64::consts::PI * far * cut;
                    let sinc = if turn == 0. { 1. } else { turn.sin() / turn };
                    let weight =
                        sinc * (0.5 + 0.5 * (std::f64::consts::PI * far / HALF as f64).cos());
                    sum += weight * f64::from(one);
                    all += weight;
                }
                self.held.push((sum / all) as f32);
                self.at += self.step;
            }
            let used = (self.at as usize + 1 - HALF).min(self.raw.len());
            self.raw.drain(..used);
            self.at -= used as f64;

            let mut out = Vec::new();
            let (mut frame, mut heard) = ([0.; FRAME], [0.; FRAME]);
            let mut whole = self.held.chunks_exact(FRAME);
            for chunk in &mut whole {
                // It counts in 16-bit steps.
                for (to, from) in frame.iter_mut().zip(chunk) {
                    *to = from * 32_768.;
                }
                self.state.process_frame(&mut heard, &frame);
                // The first one fades in with a click.
                if !std::mem::take(&mut self.first) {
                    out.extend(heard.iter().map(|one| (one / 32_768.).clamp(-1., 1.)));
                }
            }
            let rest = whole.remainder().len();
            self.held.drain(..self.held.len() - rest);
            out
        }
    }
}

#[cfg(test)]
mod tests {
    use super::native;
    use std::{
        sync::{Arc, Mutex},
        time::{Duration, Instant},
    };

    #[test]
    fn noise_goes_and_every_rate_comes_out_at_48k() {
        for rate in [16_000, 44_100, 48_000, 96_000] {
            let mut clean = super::clean::Clean::new(rate);
            // Two seconds of a fan's rumble, a fiftieth of a second at a time.
            let (mut seed, mut low) = (1_u32, 0.);
            let (mut out, mut loud) = (Vec::new(), 0.);
            for _ in 0..100 {
                let hiss: Vec<f32> = (0..rate / 50)
                    .map(|_| {
                        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                        low += ((seed >> 16) as f32 / 65_536. - 0.5 - low) * 1500. / rate as f32;
                        low
                    })
                    .collect();
                loud += hiss.iter().map(|one| one * one).sum::<f32>() / hiss.len() as f32 / 100.;
                out.extend(clean.run(&hiss));
            }
            assert!(out.len().abs_diff(96_000) < 1500, "{rate}: {}", out.len());
            let late = &out[48_000..];
            let left = late.iter().map(|one| one * one).sum::<f32>() / late.len() as f32;
            assert!(left < loud / 10., "{rate}: {left} of {loud}");
        }
    }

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
            let rate = native::open(turn, String::new(), true, move |samples| {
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
