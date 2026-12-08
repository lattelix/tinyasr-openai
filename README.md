# tinyasr-openai

![An audio waveform passing through a chip and emerging as lines of text](docs/cover.jpg)

Run [tinyasr](https://github.com/dkaraush/tinyasr) on your computer and transcribe files from MacWhisper or other clients that use the OpenAI transcription API. The adapter runs tinyasr's WebAssembly engine with the pinned English, Russian, and Ukrainian model used by Telegram Dictator. It runs independently of Dictator and its VM.

## Start

Requires Node.js 20 or newer and FFmpeg on PATH. The setup command downloads approximately 36 MB of upstream files, pinned by commit and SHA-256. The server listens on 127.0.0.1 and processes audio locally.

```sh
node assets.mjs
node server.mjs
```

Set `PORT` to change the default port (8765) or `FFMPEG` to point to a specific FFmpeg executable.

## Use it in MacWhisper

1. Open **Settings → Cloud Models → Custom** and configure the **Custom OpenAI Compatible Whisper Provider**.
2. Enter **Base URL** `http://127.0.0.1:8765`, **Authentication Token** `local` and **Model Name** `tinyasr-en-ru-uk`. MacWhisper adds the transcription path itself. The token is a placeholder for the UI.
3. In the model picker, choose **Cloud Models → Custom Provider → Whisper v1**. Open an audio or video file and select English, Russian, Ukrainian, or Auto Detect.

Verified with a Russian WAV in MacWhisper 15.10 on Apple silicon.

## Use the API

```sh
curl -fsS http://127.0.0.1:8765/v1/audio/transcriptions \
  -F file=@recording.wav \
  -F model=tinyasr-en-ru-uk \
  -F language=ru \
  -F response_format=verbose_json
```

The service exposes `GET /v1/models` and accepts `json`, `verbose_json`, `text`, `srt`, and `vtt`. Transcription is limited to one request at a time, 64 MiB per request, and 30 minutes of decoded audio. It provides text and timing, with no translation, streaming or speaker labels. Whisper-specific confidence fields in `verbose_json` are compatibility placeholders. The app does not need a real API key. Keep the service on loopback.

## How it works

MacWhisper sends the file to the adapter on localhost. FFmpeg decodes it to mono 16 kHz PCM. The Node process runs the tinyasr WebAssembly engine, which returns text and word timings. The adapter formats that result for the transcription API. Its setup step downloads and verifies the engine and weights. Once set up, transcription works offline.

The current implementation buffers the upload and decoded audio in memory, and inference runs in the server process. Longer files can use considerably more memory than the 36 MB download suggests. Start with a short clip. Press **Ctrl+C** in the server terminal to stop it. To switch back, select your local model in MacWhisper.

## Roadmap

- **Longer recordings with bounded memory.** Measure peak RSS and elapsed time on Apple silicon, then decode in chunks, preserve timing across chunks, and move inference into a cancellable worker. Raise the current duration limit after verifying memory and transcript quality on real recordings.
- **MacWhisper compatibility.** Expand file and language coverage, improve errors, and test captions and timestamp export on longer recordings.
- **Speaker diarization.** Evaluate a separate local model for speaker segmentation and embeddings. tinyasr supplies text and timing, which can be aligned with speaker turns. Measure accuracy and memory cost before adding an optional feature. Verify whether MacWhisper imports speaker labels from a custom provider.
- **Agent integration.** Prototype a small local MCP server for transcription and status, with deliberately scoped file access. Add an installation and usage skill so coding agents can verify prerequisites, set up the adapter, and run a smoke test with the user's approval.

## License and credits

The adapter is GPL-3.0-or-later. The tinyasr engine and weights are downloaded from the [upstream source at the pinned revision](https://github.com/dkaraush/tinyasr/tree/58079749c5b6b7a42b5fba3a7d14f9e65af2baa1). See upstream for its GPL license, model and training-data attribution, and Silero VAD credits. The repository contains the adapter source, with the engine and model downloaded during setup.
