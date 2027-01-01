# Arsis Bot

A Discord bot for the Arsis community. It answers questions from the [Astra](https://github.com/Boof2015/astra/wiki) and [Prism](https://github.com/Boof2015/prism/wiki) wikis, replacing the separate bot each of them had.

Automatic translation into English is planned next, for text channels first and voice channels after that.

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
| `/arsis status` | Shows both indexes, and whether searches are paused |
| `/arsis refresh` | Pulls both wikis and rebuilds their indexes |
| `/arsis inspect` | Shows how a question was ranked. Pick a wiki to test `/wiki`, or leave it empty to test mentions |
| `/arsis pause` | Stops wiki searches, with an optional reason and automatic resume |
| `/arsis resume` | Starts them again |

## Discord setup

1. Create an application in the [Discord Developer Portal](https://discord.com/developers/applications).
2. On its **Installation** page, turn on **Guild Install** with the `bot` and `applications.commands` scopes.
3. Give the bot **View Channels**, **Send Messages**, **Send Messages in Threads**, **Embed Links** and **Read Message History**.
4. Run `cp .env.example .env`, then fill in the bot token and the application ID.

## Run it locally

Needs Node.js 22 or newer, and Git.

```sh
npm ci
npm run commands:register
npm run dev
```

The first start downloads about 330 MB for the embedding model and clones both wikis into `data/`. Set `DISCORD_GUILD_ID` to register the commands in one server only.

## Test without Discord

```sh
npm test
npm run search -- "the words are ahead of the singer" --semantic
npm run evaluate -- --semantic --summary-only
```

`evaluate` runs the questions in `test/queries-astra` and `test/queries-prism` and fails if too few find the right section. It scores each question twice: with the wiki chosen, as `/wiki` does, and with both searched, as a mention does. Add `--wiki=astra` or `--wiki=prism` to run one set.

These use the wikis in `data/wikis`, which the bot clones when it first starts. To use other checkouts, set `ASTRA_WIKI_DIRECTORY` and `PRISM_WIKI_DIRECTORY`.

## Deploy with Docker

The server needs Docker Engine with the Compose plugin. The bot only makes outgoing connections, so there are no ports to open.

```sh
cp .env.example .env    # then fill it in
docker compose build
docker compose run --rm arsis node dist/src/discord/registerCommands.js
docker compose up -d
docker compose logs -f
```

It's running once the log says `Discord connected`. The first start takes a few minutes and up to about 3 GB of memory, because it downloads the model and indexes every section. After a restart it reuses that index and settles around 1.6 GB.

The wikis, model and pause state live in the `arsis-data` volume, which survives updates.

To update:

```sh
git pull --ff-only
docker compose up -d --build
```

Register the commands again only when they have changed.

## Settings

| Variable | Default | Purpose |
| --- | --- | --- |
| `DISCORD_TOKEN` | required | Bot token |
| `DISCORD_CLIENT_ID` | required | Application ID |
| `DISCORD_GUILD_ID` | empty | Registers commands in one server instead of everywhere |
| `WIKI_SYNC_ENABLED` | `true` | Clone and update the wikis automatically |
| `WIKI_POLL_MINUTES` | `5` | How often to check for wiki changes, at least 1 |
| `SEMANTIC_SEARCH_ENABLED` | `true` | Use EmbeddingGemma. Off means keyword search only |
| `ASTRA_WIKI_DIRECTORY` | `./data/wikis/astra` | Astra wiki checkout |
| `PRISM_WIKI_DIRECTORY` | `./data/wikis/prism` | Prism wiki checkout |
| `MODEL_CACHE_DIRECTORY` | `./data/model-cache` | Downloaded model files |
| `EMBEDDING_CACHE_DIRECTORY` | `./data/embeddings` | Saved embeddings, so only changed sections are redone |
| `BOT_STATE_FILE` | `./data/bot-state.json` | Pause state |

EmbeddingGemma is provided under the [Gemma terms of use](https://ai.google.dev/gemma/terms).
