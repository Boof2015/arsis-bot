# Arsis Bot

A Discord bot for the Arsis community. It translates conversations as they happen, and answers questions from the [Astra](https://github.com/Boof2015/astra/wiki) and [Prism](https://github.com/Boof2015/prism/wiki) wikis, replacing the separate bot each of them had.

## Translation

In channels where it's turned on:

- A message that isn't in English gets an English translation under it.
- A reply to someone who wrote in another language is translated into that language. Replying to the translation works too.
- Editing a message updates its translation, and deleting it removes the translation.

Translations are posted with the sender's name and avatar, never ping anyone, and link back to the original message.

For an icon in front of each translation, upload `assets/translation.png` to the server as an emoji named `translation`. Any other picture works too. Without that emoji there's no icon.

Anywhere the bot is, right-clicking a message and choosing **Apps > Translate** privately shows it in the reader's own Discord language.

Use `/arsis translate` to turn a channel on or off. Every channel starts off. Threads follow their channel.

### How it works

Two small detectors judge the language. When they disagree, which is mostly on slang, Gemma 4 E2B picks between their guesses. Messages of a word or two can look like several languages, so for those it's also told which language the writer last used besides English. That's remembered for a day, in memory only. Gemma then translates, one message at a time, and everything runs on the bot's own server. Mentions, links, emoji and code are swapped for short markers first, so the model can't change them.

If a channel moves faster than the model, automatic translations that have waited a minute are skipped. Message text is never saved to disk. Recent translations are kept in memory until the bot restarts.

## Voice translation

`/arsis voice` brings the bot into a voice channel. When someone there speaks another language, the English translation appears in that channel's chat under their name, usually a few seconds after they stop talking. English speech isn't posted. The bot says in the chat that it's listening, and leaves when everyone else does.

With `/arsis voice state:auto`, it joins one channel on its own whenever someone is in it. A channel made for this, with a name that says so, lets people choose whether they're listened to. `state:off` stops that too.

It understands Arabic, Chinese, Dutch, English, French, German, Greek, Italian, Japanese, Korean, Polish, Portuguese, Spanish and Vietnamese. Other languages are ignored, and very short phrases are sometimes missed.

Where text translation is also on, replying to one of these posts translates the reply into the speaker's language.

### How it works

Everyone is heard separately, so people talking over each other don't get mixed up. Silero VAD finds the speech, Cohere Transcribe 2 Nano writes it down, and then it's translated the same way as text. Anything the speech model is less than 85% sure of is dropped, because it writes nonsense for languages it doesn't know. All of it runs on the bot's own server, and the models take turns so that they don't slow each other down.

Audio is never saved. It's kept in memory only until it's written down. What was said and who said it never appear in the logs.

## Wiki search

- `/wiki astra` and `/wiki prism` search one wiki.
- Mentioning the bot with a question searches both, unless the question names Astra or Prism.
- Right-clicking a message and choosing **Apps > Search the Wikis** searches with that message's text, the same way a mention does.

The answer is an excerpt from the wiki with a link to the exact section. Nothing is generated, and questions aren't stored.

Sections are ranked by meaning with EmbeddingGemma 300M, which runs on the bot's own server. Exact titles, headings and the phrases in `config/*-aliases.yml` take priority, and keyword search takes over if the model can't start. Both wikis share one loaded copy of the model. They are checked for changes every 5 minutes.

## Admin commands

These need **Manage Server**, and only the person who runs them sees the reply.

| Command | What it does |
| --- | --- |
| `/arsis status` | Shows both wiki indexes, whether searches are paused, and which channels are translated |
| `/arsis translate` | Turns automatic translation on or off in a channel |
| `/arsis voice` | Starts or stops translating a voice channel, or joins one on its own with `auto` |
| `/arsis refresh` | Pulls both wikis and rebuilds their indexes |
| `/arsis inspect` | Shows how a question was ranked. Pick a wiki to test `/wiki`, or leave it empty to test mentions |
| `/arsis pause` | Stops wiki searches, with an optional reason and automatic resume |
| `/arsis resume` | Starts them again |

## Discord setup

1. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications).
2. On its **Installation** page, turn on **Guild Install** with the `bot` and `applications.commands` scopes.
3. On its **Bot** page, turn on **Message Content Intent**. Translation needs it to read messages.
4. Give the bot **View Channels**, **Send Messages**, **Send Messages in Threads**, **Embed Links**, **Read Message History**, **Manage Webhooks** and **Connect**.
5. Run `cp .env.example .env`, then fill in the bot token.

## Run it locally

Needs Node.js 22.12 or newer, and Git.

```sh
npm ci
npm run dev
```

The first start downloads about 330 MB for the embedding model and clones both wikis into `data/`. Set `DISCORD_GUILD_ID` to register the commands in one server only.

## Test without Discord

```sh
npm test
npm run search -- "the words are ahead of the singer" --semantic
npm run evaluate -- --semantic --summary-only
```

To try translation, run any llama-server with Gemma 4 E2B and set `TRANSLATION_MODEL_URL` to it:

```sh
npm run translate -- "mds fui te defender e vc me manda essa kkkkk"
npm run translate -- "that intro is unreal" --to=ja
npm run evaluate:languages
```

`evaluate` runs the questions in `test/queries-astra` and `test/queries-prism` and fails if too few find the right section. It scores each question twice: with the wiki chosen, as `/wiki` does, and with both searched, as a mention does. Add `--wiki=astra` or `--wiki=prism` to run one set.

These use the wikis in `data/wikis`, which the bot clones when it first starts. To use other checkouts, set `ASTRA_WIKI_DIRECTORY` and `PRISM_WIKI_DIRECTORY`.

## Deploy with Docker

The server needs Docker Engine with the Compose plugin. The bot only makes outgoing connections, so there are no ports to open.

```sh
cp .env.example .env    # then fill it in
docker compose up -d --build
docker compose logs -f
```

It's running once the log says `Discord connected`. The next line says whether its commands were registered, and what to do if they weren't. The first start takes a few minutes and up to about 3 GB of memory, because it downloads the models and indexes every wiki section. Gemma is a 3.3 GB download and the speech model 0.5 GB, and translation starts working once those are done. After a restart the bot settles around 1.6 GB. Gemma needs up to about 4.7 GB, and the speech model about 1 GB.

The wikis, settings and embedding model live in the `arsis-data` volume and the other models in `translator-models` and `listener-models`. They all survive updates.

To update:

```sh
git pull --ff-only
docker compose up -d --build
```

## Settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `DISCORD_TOKEN` | required | Bot token |
| `DISCORD_GUILD_ID` | empty | Registers commands in one server instead of everywhere |
| `WIKI_SYNC_ENABLED` | `true` | Clone and update the wikis automatically |
| `WIKI_POLL_MINUTES` | `5` | How often to check for wiki changes, at least 1 |
| `SEMANTIC_SEARCH_ENABLED` | `true` | Use EmbeddingGemma. Off means keyword search only |
| `ASTRA_WIKI_DIRECTORY` | `./data/wikis/astra` | Astra wiki checkout |
| `PRISM_WIKI_DIRECTORY` | `./data/wikis/prism` | Prism wiki checkout |
| `MODEL_CACHE_DIRECTORY` | `./data/model-cache` | Downloaded model files |
| `EMBEDDING_CACHE_DIRECTORY` | `./data/embeddings` | Saved embeddings, so only changed sections are redone |
| `BOT_STATE_FILE` | `./data/bot-state.json` | Pause state |
| `TRANSLATION_MODEL_URL` | set by Compose | Where llama-server runs. Translation is off without it |
| `SPEECH_MODEL_URL` | set by Compose | Where the speech model runs. Voice translation is off without it |
| `TRANSLATION_THREADS` | `4` | CPU cores that translation and speech may use |
| `TRANSLATION_SETTINGS_FILE` | `./data/translation.json` | Which channels are translated, and which voice channel it joins on its own |

EmbeddingGemma is provided under the [Gemma terms of use](https://ai.google.dev/gemma/terms). Gemma 4, [Cohere Transcribe 2 Nano](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano) and [ELD](https://github.com/nitotm/efficient-language-detector-js) are Apache 2.0. [Silero VAD](https://github.com/snakers4/silero-vad) is MIT. The [fastText language model](https://fasttext.cc/docs/en/language-identification.html) is CC BY-SA 3.0.
