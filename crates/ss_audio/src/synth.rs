use std::f32::consts::PI;

use crate::{
    Result, SsAudioError,
    chord::PlayableChord,
    config::{EffectConfig, SynthConfig, Waveform},
};

pub fn render_progression_mono(chords: &[PlayableChord], config: &SynthConfig) -> Result<Vec<f32>> {
    validate_config(config)?;
    if chords.is_empty() {
        return Err(SsAudioError::InvalidConfig(
            "progression must have at least one chord".to_string(),
        ));
    }

    let chord_secs = (60.0 / config.bpm) * config.beats_per_chord;
    let samples_per_chord = (chord_secs * config.sample_rate as f32) as usize;
    if samples_per_chord == 0 {
        return Err(SsAudioError::InvalidConfig(
            "computed chord duration has zero samples".to_string(),
        ));
    }

    let mut out = Vec::with_capacity(samples_per_chord * chords.len());
    let sr_f = config.sample_rate as f32;

    for chord in chords {
        for i in 0..samples_per_chord {
            let t = i as f32 / sr_f;
            let env = envelope(
                i,
                samples_per_chord,
                config.attack_s,
                config.release_s,
                sr_f,
            );
            let mut s = 0.0;

            for midi in &chord.midi_notes {
                let freq = midi_to_hz(*midi);
                s += osc_sample(config.waveform, freq, t);
            }

            if !chord.midi_notes.is_empty() {
                s /= chord.midi_notes.len() as f32;
            }

            out.push((s * env * config.master_gain).clamp(-1.0, 1.0));
        }
    }

    apply_filter_chain(&mut out, config, sr_f);
    apply_effect_chain(&mut out, config);

    Ok(out)
}

fn validate_config(config: &SynthConfig) -> Result<()> {
    if config.sample_rate == 0 {
        return Err(SsAudioError::InvalidConfig(
            "sample_rate must be > 0".to_string(),
        ));
    }
    if config.bpm <= 0.0 {
        return Err(SsAudioError::InvalidConfig("bpm must be > 0".to_string()));
    }
    if config.beats_per_chord <= 0.0 {
        return Err(SsAudioError::InvalidConfig(
            "beats_per_chord must be > 0".to_string(),
        ));
    }
    Ok(())
}

fn envelope(i: usize, total: usize, attack_s: f32, release_s: f32, sample_rate: f32) -> f32 {
    let attack = (attack_s.max(0.0) * sample_rate) as usize;
    let release = (release_s.max(0.0) * sample_rate) as usize;

    if attack > 0 && i < attack {
        return i as f32 / attack as f32;
    }

    if release > 0 && i >= total.saturating_sub(release) {
        let remain = total.saturating_sub(i);
        return (remain as f32 / release as f32).clamp(0.0, 1.0);
    }

    1.0
}

fn osc_sample(waveform: Waveform, freq: f32, t: f32) -> f32 {
    let phase = 2.0 * PI * freq * t;
    match waveform {
        Waveform::Sine => phase.sin(),
        Waveform::Square => {
            if phase.sin() >= 0.0 {
                1.0
            } else {
                -1.0
            }
        }
        Waveform::Saw => {
            let x = (freq * t).fract();
            (2.0 * x) - 1.0
        }
        Waveform::Triangle => (2.0 / PI) * phase.sin().asin(),
    }
}

fn midi_to_hz(midi: u8) -> f32 {
    440.0 * 2.0_f32.powf((midi as f32 - 69.0) / 12.0)
}

fn apply_filter_chain(samples: &mut [f32], config: &SynthConfig, sample_rate: f32) {
    let Some(filter) = &config.filter else {
        return;
    };
    if !filter.enabled || filter.cutoff_hz <= 0.0 {
        return;
    }

    // One-pole low-pass. Resonance is reserved for a future biquad implementation.
    let dt = 1.0 / sample_rate;
    let rc = 1.0 / (2.0 * PI * filter.cutoff_hz.max(20.0));
    let alpha = dt / (rc + dt);
    let mut y = 0.0f32;
    for x in samples.iter_mut() {
        y += alpha * (*x - y);
        *x = y;
    }
}

fn apply_effect_chain(samples: &mut [f32], config: &SynthConfig) {
    for effect in &config.effects {
        match effect {
            EffectConfig::Compression {
                threshold_db,
                ratio,
                makeup_gain_db,
            } => apply_compression(samples, *threshold_db, *ratio, *makeup_gain_db),
            EffectConfig::Distortion { drive, mix } => apply_distortion(samples, *drive, *mix),
            EffectConfig::Phase {
                rate_hz,
                depth,
                mix,
                feedback,
            } => apply_phase(
                samples,
                config.sample_rate as f32,
                *rate_hz,
                *depth,
                *mix,
                *feedback,
            ),
            EffectConfig::Chorus {
                rate_hz,
                depth_ms,
                mix,
            } => apply_chorus(
                samples,
                config.sample_rate as f32,
                *rate_hz,
                *depth_ms,
                *mix,
            ),
            EffectConfig::Delay {
                mix,
                feedback,
                time_ms,
            } => {
                let delay_samples =
                    ((config.sample_rate as f32 * *time_ms / 1000.0).max(1.0)) as usize;
                if delay_samples >= samples.len() {
                    continue;
                }
                let dry = 1.0 - mix.clamp(0.0, 1.0);
                let wet = mix.clamp(0.0, 1.0);
                let fb = feedback.clamp(0.0, 0.95);

                let mut buffer = vec![0.0f32; delay_samples];
                for (i, x) in samples.iter_mut().enumerate() {
                    let idx = i % delay_samples;
                    let delayed = buffer[idx];
                    let out = (*x * dry) + (delayed * wet);
                    buffer[idx] = *x + (delayed * fb);
                    *x = out.clamp(-1.0, 1.0);
                }
            }
            EffectConfig::Reverb { mix, room_size } => {
                apply_reverb(samples, config.sample_rate as f32, *mix, *room_size)
            }
        }
    }
}

fn apply_compression(samples: &mut [f32], threshold_db: f32, ratio: f32, makeup_gain_db: f32) {
    let ratio = ratio.max(1.0);
    let threshold_amp = db_to_amp(threshold_db);
    let makeup_amp = db_to_amp(makeup_gain_db);

    for x in samples.iter_mut() {
        let sign = x.signum();
        let amp = x.abs();
        let compressed = if amp <= threshold_amp {
            amp
        } else {
            threshold_amp + (amp - threshold_amp) / ratio
        };
        *x = (sign * compressed * makeup_amp).clamp(-1.0, 1.0);
    }
}

fn apply_distortion(samples: &mut [f32], drive: f32, mix: f32) {
    let drive = drive.max(0.0);
    let mix = mix.clamp(0.0, 1.0);
    let dry = 1.0 - mix;

    for x in samples.iter_mut() {
        let distorted = (*x * (1.0 + drive)).tanh();
        *x = ((*x * dry) + (distorted * mix)).clamp(-1.0, 1.0);
    }
}

fn apply_phase(
    samples: &mut [f32],
    sample_rate: f32,
    rate_hz: f32,
    depth: f32,
    mix: f32,
    feedback: f32,
) {
    let rate_hz = rate_hz.max(0.01);
    let depth = depth.clamp(0.0, 1.0);
    let mix = mix.clamp(0.0, 1.0);
    let dry = 1.0 - mix;
    let feedback = feedback.clamp(-0.95, 0.95);

    let max_delay_samples = 96usize;
    let mut delay = vec![0.0f32; max_delay_samples + 2];
    let mut write_idx = 0usize;
    let mut fb = 0.0f32;

    for (i, x) in samples.iter_mut().enumerate() {
        let lfo = ((2.0 * PI * rate_hz * i as f32) / sample_rate).sin();
        let delay_samples = 2.0 + (depth * 30.0 * (0.5 + 0.5 * lfo));
        let read_pos = (write_idx as f32 - delay_samples).rem_euclid(delay.len() as f32);
        let delayed = interp_circular(&delay, read_pos);

        let wet = delayed;
        let input = *x + (fb * feedback);
        delay[write_idx] = input;
        fb = wet;

        *x = ((*x * dry) + (wet * mix)).clamp(-1.0, 1.0);
        write_idx = (write_idx + 1) % delay.len();
    }
}

fn apply_chorus(samples: &mut [f32], sample_rate: f32, rate_hz: f32, depth_ms: f32, mix: f32) {
    let rate_hz = rate_hz.max(0.01);
    let mix = mix.clamp(0.0, 1.0);
    let dry = 1.0 - mix;
    let depth_samples = ((depth_ms.max(0.1) / 1000.0) * sample_rate).max(1.0);
    let base_delay = (0.018 * sample_rate).max(1.0); // ~18 ms
    let max_delay = (base_delay + depth_samples + 2.0) as usize;

    let mut delay = vec![0.0f32; max_delay + 2];
    let mut write_idx = 0usize;

    for (i, x) in samples.iter_mut().enumerate() {
        let lfo1 = ((2.0 * PI * rate_hz * i as f32) / sample_rate).sin();
        let lfo2 = ((2.0 * PI * (rate_hz * 1.13) * i as f32) / sample_rate).sin();

        let d1 = base_delay + depth_samples * (0.5 + 0.5 * lfo1);
        let d2 = base_delay * 0.7 + depth_samples * (0.5 + 0.5 * lfo2);

        let r1 = (write_idx as f32 - d1).rem_euclid(delay.len() as f32);
        let r2 = (write_idx as f32 - d2).rem_euclid(delay.len() as f32);

        let wet = 0.5 * (interp_circular(&delay, r1) + interp_circular(&delay, r2));
        delay[write_idx] = *x;
        *x = ((*x * dry) + (wet * mix)).clamp(-1.0, 1.0);

        write_idx = (write_idx + 1) % delay.len();
    }
}

fn apply_reverb(samples: &mut [f32], sample_rate: f32, mix: f32, room_size: f32) {
    let mix = mix.clamp(0.0, 1.0);
    if mix <= 0.0 {
        return;
    }

    let room_size = room_size.clamp(0.1, 1.0);
    let mut wet = vec![0.0f32; samples.len()];

    let comb_times = [0.0297, 0.0371, 0.0411, 0.0437];
    for (idx, t) in comb_times.iter().enumerate() {
        let len = ((*t * sample_rate * (0.7 + (0.3 * room_size))) as usize).max(1);
        let mut buf = vec![0.0f32; len];
        let mut w = 0usize;
        let fb = (0.65 + 0.3 * room_size - idx as f32 * 0.03).clamp(0.2, 0.95);

        for (i, x) in samples.iter().enumerate() {
            let delayed = buf[w];
            let y = delayed;
            buf[w] = *x + delayed * fb;
            wet[i] += y;
            w = (w + 1) % len;
        }
    }

    for y in &mut wet {
        *y *= 0.25;
    }

    // Single all-pass diffusion stage.
    let ap_len = ((0.005 * sample_rate) as usize).max(1);
    let mut ap = vec![0.0f32; ap_len];
    let mut w = 0usize;
    let g = 0.5;
    for y in &mut wet {
        let delayed = ap[w];
        let input = *y;
        let output = -g * input + delayed;
        ap[w] = input + g * delayed;
        *y = output;
        w = (w + 1) % ap_len;
    }

    let dry = 1.0 - mix;
    for (x, y) in samples.iter_mut().zip(wet.into_iter()) {
        *x = ((*x * dry) + (y * mix)).clamp(-1.0, 1.0);
    }
}

fn db_to_amp(db: f32) -> f32 {
    10.0_f32.powf(db / 20.0)
}

fn interp_circular(buffer: &[f32], pos: f32) -> f32 {
    let len = buffer.len();
    let i0 = pos.floor() as usize % len;
    let i1 = (i0 + 1) % len;
    let frac = pos - pos.floor();
    (buffer[i0] * (1.0 - frac)) + (buffer[i1] * frac)
}
