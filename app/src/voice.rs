//! Voice commands: Windows' own speech recognition (SAPI), on this PC, choosing among the sentences the page gives it
//! (ui/src/lib/voice.svelte.js). It listens once, from the hotkey's press until you've said something.
//! Not `Windows.Media.SpeechRecognition`: that took 20 s to load a thousand sentences.

/// The sentence heard and whether it's sure of it, or `None` when it has no idea. Blocks for up to 8 s; `ready`
/// runs once the microphone listens. The same sentences as last time are still loaded, so that's at once.
#[cfg(windows)]
pub fn recognize(
    phrases: Vec<String>,
    ready: impl FnOnce() + Send + 'static,
) -> Result<Option<(String, bool)>, String> {
    use std::sync::{OnceLock, mpsc};
    type Ready = Box<dyn FnOnce() + Send>;
    type Ask = (
        Vec<String>,
        Ready,
        mpsc::Sender<Result<Option<(String, bool)>, String>>,
    );
    // One thread for good: what SAPI loaded stays with it.
    static EARS: OnceLock<mpsc::Sender<Ask>> = OnceLock::new();
    let ears = EARS.get_or_init(|| {
        let (asked, asks) = mpsc::channel::<Ask>();
        std::thread::spawn(move || {
            let mut loaded: Option<(Vec<String>, sapi::Loaded)> = None;
            for (phrases, ready, answer) in asks {
                let heard = (|| {
                    let kept = loaded.take().filter(|(had, _)| *had == phrases);
                    let (phrases, grammar) = match kept {
                        Some(kept) => kept,
                        None => {
                            let grammar = sapi::load(&phrases, None)?;
                            (phrases, grammar)
                        }
                    };
                    let heard = grammar.hear(ready);
                    loaded = Some((phrases, grammar));
                    heard
                })();
                let told = |error: windows::core::Error| {
                    format!("Windows speech recognition: {}", error.message())
                };
                let _ = answer.send(heard.map_err(told));
            }
        });
        asked
    });
    let (answer, heard) = mpsc::channel();
    let gone = "Voice recognition stopped. Restart StarWing.";
    ears.send((phrases, Box::new(ready), answer))
        .map_err(|_| gone)?;
    heard.recv().map_err(|_| gone)?
}

#[cfg(not(windows))]
pub fn recognize(
    _phrases: Vec<String>,
    _ready: impl FnOnce() + Send + 'static,
) -> Result<Option<(String, bool)>, String> {
    Err("Voice commands need Windows".into())
}

#[cfg(windows)]
mod sapi {
    use std::path::Path;
    use std::time::Duration;
    use windows::Win32::Media::Speech::*;
    use windows::Win32::System::Com::{
        CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx, CoTaskMemFree,
    };
    use windows::core::{HSTRING, PCWSTR, PWSTR, Result, w};

    const PATIENCE: Duration = Duration::from_secs(8);

    pub struct Loaded {
        // Held so the ones under it stay.
        _recognizer: ISpRecognizer,
        context: ISpRecoContext,
        grammar: ISpRecoGrammar,
    }

    /// Takes in the sentences, for the microphone or the sound in `file` (the test). Records nothing yet.
    pub fn load(phrases: &[String], file: Option<&Path>) -> Result<Loaded> {
        // SAFETY: plain SAPI calls; what it allocates is freed here, and the result it hands over is released by its type.
        unsafe {
            // Again on the same thread is fine.
            CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
            let recognizer: ISpRecognizer =
                CoCreateInstance(&SpInprocRecognizer, None, CLSCTX_ALL)?;
            let context = recognizer.CreateRecoContext()?;
            context.SetNotifyWin32Event()?;
            // SAPI asks for its two reserved bits beside the events wanted.
            let wanted = 1u64 << SPEI_RECOGNITION.0 | 1 << SPEI_RESERVED1.0 | 1 << SPEI_RESERVED2.0;
            context.SetInterest(wanted, wanted)?;
            let grammar = context.CreateGrammar(0)?;
            let mut start = SPSTATEHANDLE::default();
            let top = SPRAF_TopLevel.0 | SPRAF_Active.0;
            grammar.GetRule(w!("command"), 0, top as u32, true, &mut start)?;
            for phrase in phrases {
                grammar.AddWordTransition(
                    start,
                    SPSTATEHANDLE::default(),
                    &HSTRING::from(phrase),
                    w!(" "),
                    SPWT_LEXICAL,
                    1.,
                    std::ptr::null(),
                )?;
            }
            grammar.Commit(0)?;
            match file {
                Some(file) => {
                    let stream: ISpStream = CoCreateInstance(&SpStream, None, CLSCTX_ALL)?;
                    stream.BindToFile(&HSTRING::from(file), SPFM_OPEN_READONLY, None, None, 0)?;
                    recognizer.SetInput(&stream, true)?;
                }
                None => {
                    let microphone: ISpAudio = CoCreateInstance(&SpMMAudioIn, None, CLSCTX_ALL)?;
                    recognizer.SetInput(&microphone, true)?;
                }
            }
            Ok(Loaded {
                _recognizer: recognizer,
                context,
                grammar,
            })
        }
    }

    impl Loaded {
        /// Listens for one sentence. The microphone is only open in here.
        pub fn hear(&self, ready: impl FnOnce()) -> Result<Option<(String, bool)>> {
            let rule = |state| {
                // SAFETY: a null name means every top level rule.
                unsafe {
                    self.grammar
                        .SetRuleState(PCWSTR::null(), std::ptr::null_mut(), state)
                }
            };
            // Left over from last time.
            while self.event().is_some() {}
            rule(SPRS_ACTIVE)?;
            ready();
            let heard = self.wait();
            rule(SPRS_INACTIVE)?;
            heard
        }

        fn event(&self) -> Option<ISpRecoResult> {
            let (mut event, mut fetched) = (SPEVENT::default(), 0);
            // SAFETY: one event fits; its reference to the result is ours to release, which the type does.
            unsafe {
                let _ = self.context.GetEvents(1, &mut event, &mut fetched);
                (fetched == 1 && event.lParam.0 != 0)
                    .then(|| windows::core::Interface::from_raw(event.lParam.0 as _))
            }
        }

        fn wait(&self) -> Result<Option<(String, bool)>> {
            // SAFETY: what SAPI allocates is freed here.
            unsafe {
                // A time-out answers with success too: then there's no event to fetch.
                self.context
                    .WaitForNotifyEvent(PATIENCE.as_millis() as u32)?;
                let Some(result) = self.event() else {
                    return Ok(None);
                };
                let phrase = result.GetPhrase()?;
                // -1 low, 0 normal, 1 high. A closed list always matches something: low is noise, and normal is often
                // another word altogether ("no way" as "wait").
                let confidence = (*phrase).Base.Rule.Confidence;
                CoTaskMemFree(Some(phrase.cast()));
                let mut text = PWSTR::null();
                let all = u32::MAX; // SP_GETWHOLEPHRASE
                result.GetText(all, all, true, &mut text, None)?;
                let heard = text.to_string().unwrap_or_default();
                CoTaskMemFree(Some(text.0.cast_const().cast()));
                Ok((confidence >= 0).then_some((heard, confidence > 0)))
            }
        }
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::sapi::load;

    /// With a spoken "landing gear down" in the WAV file named by `STARWING_WAV`, among a list as long as the real one:
    /// `cargo test -p starwing real_voice -- --ignored --nocapture`. Without it, your microphone.
    #[test]
    #[ignore]
    fn real_voice() {
        let mut phrases: Vec<String> = (0..6000)
            .map(|n| format!("route to place number {n}"))
            .collect();
        phrases.extend(["landing gear down", "landing gear up", "open map"].map(String::from));
        let file = std::env::var_os("STARWING_WAV").map(std::path::PathBuf::from);
        let start = std::time::Instant::now();
        let heard = load(&phrases, file.as_deref())
            .unwrap()
            .hear(|| {})
            .unwrap();
        println!("{heard:?} in {:?}", start.elapsed());
        assert_eq!(heard, Some(("landing gear down".into(), true)));
    }
}
