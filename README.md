# HCI Figures

394 teaser figures from UIST 2023–2025, with captions and metadata. Browse them in the [gallery](https://dearbobby9.github.io/hci-figures/), or give this repository to an AI assistant.

A teaser is a full-width Figure 1 on a paper's first page. 394 of the 477 papers have one.

## Use it with an AI assistant

```bash
git clone --depth 1 https://github.com/DearBobby9/hci-figures
```

Open the folder in Claude Code, Codex, Cursor, or a similar tool and ask, for example:

- "Show me how haptics papers combine a device photo with a diagram in one teaser."
- "Find five teasers that explain a pipeline from left to right, and compare their layouts."

[AGENTS.md](AGENTS.md) tells the assistant how to search the figures and what it may do with them.

## What is here

| Path | Contents |
|---|---|
| `figures.jsonl` | One line per figure: title, authors, caption, topic, session, license, image path, and paper link |
| `images/cc/` | 239 figures from papers with a Creative Commons license |
| `images/no-open-license/` | 155 figures from papers without an open license |
| `sheets/` | 26 overview images showing every figure by topic for quick visual scanning |
| `index.html` and `thumbs/` | The gallery |

Sessions come from the official conference programs. Topics are our own grouping of those sessions.

## Rights

Every figure belongs to its authors and publisher. We collect them for non-commercial research and teaching, and each one links to its paper.

- **`images/cc/`**: follow the license listed for each figure in `figures.jsonl`. Some of these licenses exclude commercial use or changes.
- **`images/no-open-license/`**: for reference only. Get permission from the rights holder before you reuse one of these figures.

You are responsible for how you use the figures. We read each license from the paper or arXiv, and some may be wrong, so check the paper before you reuse anything.

## Ask us to remove a figure

If you hold the rights to a figure or appear in one, write to [difan.jia@utdallas.edu](mailto:difan.jia@utdallas.edu) with the paper title. We will take it down within 72 hours. We cannot recall copies that other people have already downloaded.

## License

The [MIT license](LICENSE) covers the gallery code only. It does not cover the figures or captions.
