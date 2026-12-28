mod chord;
mod config;
mod synth;

use thiserror::Error;

#[cfg(not(target_arch = "wasm32"))]
mod audio_output;
#[cfg(not(target_arch = "wasm32"))]
mod midi;
#[cfg(not(target_arch = "wasm32"))]
mod wav;

pub use chord::{PlayableChord, chord_symbol_to_playable};
pub use config::{
    EffectConfig, EffectPreset, FilterConfig, SynthConfig, Waveform, effect_preset_by_name,
    preset_catalog, preset_names,
};
pub use synth::render_progression_mono;

#[cfg(not(target_arch = "wasm32"))]
pub use audio_output::{default_output_sample_rate, play_mono_blocking};
#[cfg(not(target_arch = "wasm32"))]
pub use midi::{available_midi_output_ports, send_progression_midi_blocking};
#[cfg(not(target_arch = "wasm32"))]
pub use wav::write_wav_mono_i16;

pub type Result<T> = std::result::Result<T, SsAudioError>;

#[derive(Debug, Error)]
pub enum SsAudioError {
    #[error("invalid synth configuration: {0}")]
    InvalidConfig(String),
    #[error("invalid chord symbol: {0}")]
    InvalidChordSymbol(String),
    #[error("midi note out of range: {0}")]
    MidiOutOfRange(i16),
    #[error("audio output error: {0}")]
    AudioOutput(String),
    #[error("wav output error: {0}")]
    WavOutput(String),
    #[error("midi output error: {0}")]
    MidiOutput(String),
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_chord_symbol() {
        let chord = chord_symbol_to_playable("Dm7", 4).expect("Dm7 should parse");
        assert_eq!(chord.midi_notes, vec![62, 65, 69, 72]);
    }

    #[test]
    fn renders_audio_buffer() {
        let chord = chord_symbol_to_playable("Cmaj7", 4).expect("Cmaj7 parse");
        let cfg = SynthConfig {
            bpm: 120.0,
            beats_per_chord: 1.0,
            sample_rate: 8_000,
            ..SynthConfig::default()
        };

        let samples = render_progression_mono(&[chord], &cfg).expect("render");
        assert!(!samples.is_empty());
        assert_eq!(samples.len(), 4_000);
    }

    #[test]
    #[cfg(not(target_arch = "wasm32"))]
    fn validates_midi_channel_range() {
        assert!(midi::validate_midi_channel(1).is_ok());
        assert!(midi::validate_midi_channel(16).is_ok());
        assert!(midi::validate_midi_channel(0).is_err());
        assert!(midi::validate_midi_channel(17).is_err());
    }

    #[test]
    fn preset_catalog_is_nontrivial() {
        let names = preset_names();
        assert!(names.len() >= 7);
        assert!(effect_preset_by_name("warm-pad").is_some());
        assert!(effect_preset_by_name("ambient_wash").is_some());
        assert!(effect_preset_by_name("lofi").is_some());
    }

    #[test]
    fn renders_with_full_effect_chain() {
        let chord = chord_symbol_to_playable("Cmaj7", 4).expect("parse");
        let cfg = SynthConfig {
            bpm: 120.0,
            beats_per_chord: 1.0,
            sample_rate: 8_000,
            effects: vec![
                EffectConfig::Compression {
                    threshold_db: -18.0,
                    ratio: 3.0,
                    makeup_gain_db: 2.0,
                },
                EffectConfig::Distortion {
                    drive: 1.2,
                    mix: 0.25,
                },
                EffectConfig::Phase {
                    rate_hz: 0.35,
                    depth: 0.7,
                    mix: 0.3,
                    feedback: 0.2,
                },
                EffectConfig::Chorus {
                    rate_hz: 0.8,
                    depth_ms: 8.0,
                    mix: 0.25,
                },
                EffectConfig::Delay {
                    mix: 0.2,
                    feedback: 0.3,
                    time_ms: 180.0,
                },
                EffectConfig::Reverb {
                    mix: 0.2,
                    room_size: 0.7,
                },
            ],
            ..SynthConfig::default()
        };

        let out = render_progression_mono(&[chord], &cfg).expect("render");
        assert_eq!(out.len(), 4_000);
        assert!(out.iter().all(|x| x.is_finite()));
    }
}
