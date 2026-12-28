use std::sync::Arc;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};

use crate::{Result, SsAudioError};

pub fn default_output_sample_rate() -> Result<u32> {
    let host = cpal::default_host();
    let device = host
        .default_output_device()
        .ok_or_else(|| SsAudioError::AudioOutput("no output device available".to_string()))?;
    let cfg = device
        .default_output_config()
        .map_err(|e| SsAudioError::AudioOutput(e.to_string()))?;
    Ok(cfg.sample_rate().0)
}

pub fn play_mono_blocking(samples: &[f32], sample_rate: u32) -> Result<()> {
    let host = cpal::default_host();
    let device = host
        .default_output_device()
        .ok_or_else(|| SsAudioError::AudioOutput("no output device available".to_string()))?;

    let supported_config = device
        .default_output_config()
        .map_err(|e| SsAudioError::AudioOutput(e.to_string()))?;
    let channels = supported_config.channels() as usize;

    let mut config = supported_config.config();
    config.sample_rate = cpal::SampleRate(sample_rate);

    let samples = Arc::new(samples.to_vec());
    let data_len = samples.len();
    let err_fn = |err| eprintln!("audio stream error: {err}");

    let stream = match supported_config.sample_format() {
        cpal::SampleFormat::F32 => {
            let samples = Arc::clone(&samples);
            let mut idx: usize = 0;
            device
                .build_output_stream(
                    &config,
                    move |data: &mut [f32], _| {
                        for frame in data.chunks_mut(channels) {
                            let value = if idx < data_len { samples[idx] } else { 0.0 };
                            idx = idx.saturating_add(1);
                            for sample in frame.iter_mut() {
                                *sample = value;
                            }
                        }
                    },
                    err_fn,
                    None,
                )
                .map_err(|e| SsAudioError::AudioOutput(e.to_string()))?
        }
        cpal::SampleFormat::I16 => {
            let samples = Arc::clone(&samples);
            let mut idx: usize = 0;
            device
                .build_output_stream(
                    &config,
                    move |data: &mut [i16], _| {
                        for frame in data.chunks_mut(channels) {
                            let value = if idx < data_len { samples[idx] } else { 0.0 };
                            idx = idx.saturating_add(1);
                            let v = (value * i16::MAX as f32) as i16;
                            for sample in frame.iter_mut() {
                                *sample = v;
                            }
                        }
                    },
                    err_fn,
                    None,
                )
                .map_err(|e| SsAudioError::AudioOutput(e.to_string()))?
        }
        cpal::SampleFormat::U16 => {
            let samples = Arc::clone(&samples);
            let mut idx: usize = 0;
            device
                .build_output_stream(
                    &config,
                    move |data: &mut [u16], _| {
                        for frame in data.chunks_mut(channels) {
                            let value = if idx < data_len { samples[idx] } else { 0.0 };
                            idx = idx.saturating_add(1);
                            let scaled = ((value + 1.0) * 0.5 * u16::MAX as f32) as u16;
                            for sample in frame.iter_mut() {
                                *sample = scaled;
                            }
                        }
                    },
                    err_fn,
                    None,
                )
                .map_err(|e| SsAudioError::AudioOutput(e.to_string()))?
        }
        _ => {
            return Err(SsAudioError::AudioOutput(
                "unsupported output sample format".to_string(),
            ));
        }
    };

    stream
        .play()
        .map_err(|e| SsAudioError::AudioOutput(e.to_string()))?;

    let seconds = samples.len() as f32 / sample_rate as f32;
    std::thread::sleep(std::time::Duration::from_secs_f32(seconds + 0.05));
    drop(stream);
    Ok(())
}
