# tinyasr-openai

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

## License and credits

The adapter is GPL-3.0-or-later. The tinyasr engine and weights are downloaded from the [upstream source at the pinned revision](https://github.com/dkaraush/tinyasr/tree/58079749c5b6b7a42b5fba3a7d14f9e65af2baa1). See upstream for its GPL license, model and training-data attribution, and Silero VAD credits. The repository contains the adapter source, with the engine and model downloaded during setup.
