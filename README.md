# HCI Figures

[Browse all 6297 figures](https://dearbobby9.github.io/hci-figures/) · [CHI](https://dearbobby9.github.io/hci-figures/?venue=CHI) · [UIST](https://dearbobby9.github.io/hci-figures/?venue=UIST) · [IMWUT](https://dearbobby9.github.io/hci-figures/?venue=IMWUT)

The gallery shows one illustration each from 6297 of the 6547 papers in CHI, UIST, and IMWUT (2023–2026).

We use Figure 1 on any page, at any width. When there is no Figure 1, we use the first available illustration, including appendix figures and images embedded in tables. Each entry gives the original label and the page in the paper. We list [250 papers without illustrations](https://dearbobby9.github.io/hci-figures/without-figures.html) separately.

Select a year to zoom in, or choose **List** for larger text. Use the arrow keys to move between papers and Enter to open one. **Full image** opens the illustration in a new tab. **Copy link** shares the figure with its caption and paper details.

The gallery follows your system appearance by default. Click the sun or moon next to **Star the repo** to switch modes. Your browser remembers the choice. To follow the system again, open **HCI Figures** and check **Use system appearance**. The figures keep their original colors.

## Find a paper

CHI and UIST follow the conference year and session. IMWUT follows the publication year, with the March, June, September and December issues in order. **Browse** covers all three venues. Select **IMWUT** and open **Issues** to jump to a month or see a UbiComp session across publication years.

Try `September 2026`, `Issue 3`, or a DOI. Select the match count to see all results in a list. When the catalogue and the PDF give different article numbers, either number works. To narrow the results, search for `2026 catalogue article 227` or `2026 PDF article 227`.

## Use it with an AI assistant

For a quick search, open the [figure index](https://raw.githubusercontent.com/DearBobby9/hci-figures/main/figures.jsonl) and follow the `image` paths relative to [the repository](https://github.com/DearBobby9/hci-figures). The full working tree takes about 660 MB. To keep a local copy, run

```bash
git clone --depth 1 https://github.com/DearBobby9/hci-figures
```

Open the folder in Claude Code, Codex, Cursor, or a similar tool and try one of these questions.

- "Show me how haptics papers combine a device photo with a diagram in the same figure."
- "Find five figures that explain a pipeline from left to right, and compare their layouts."

[AGENTS.md](AGENTS.md) describes the fields and how to search the collection.

## What is here

| Path | Contents |
|---|---|
| `figures.jsonl` | One line per figure: title, authors, caption, session, license, image path, and paper link |
| `images/cc/` | 4400 figures with a recorded Creative Commons license or CC0 dedication |
| `images/no-open-license/` | 1897 figures with no verified open license for the source copy |
| `sheets/` | 327 overview images grouped by publication year and session or issue |
| `index.html` and `thumbs/` | The gallery |

Page numbers start at the first page of the source paper and exclude repository covers. For 1456 papers we link to the exact arXiv revision used. When we verify a different title or author order in the publisher’s PDF, we show it first and keep the catalogue entry in the details. For preprints we show the catalogue entry first. You can search for either title.

We crop figures from the PDFs, resize them for display and save them as WebP. Captions are extracted from the paper and cleaned up for reading. We label excerpts and notes written for the gallery. We have not screened each image for identifiable people.

See the [change log](CHANGELOG.md) and [citation for the gallery](CITATION.cff). Cite the original paper when discussing a figure.

## Rights

Every figure belongs to its authors and publisher. We collect them for non-commercial research and teaching, and each one links to its paper. [Cover image credits](share-credits.txt).

- **`images/cc/`**: follow the license listed for each figure in `figures.jsonl`. Some of these licenses exclude commercial use or changes.
- **`images/no-open-license/`**: for reference only. Get permission from the rights holder before you reuse one of these figures.

You are responsible for how you use the figures. Check the source copy and any separate image credits before reuse. License records come from the paper, the repository cover or arXiv.

## Ask us to remove a figure

If you hold the rights to a figure or appear in one, write to [difan.jia@utdallas.edu](mailto:difan.jia@utdallas.edu) with the paper title. We will take it down within 72 hours. We cannot recall copies that other people have already downloaded.

## License

The [MIT license](LICENSE) covers the gallery code only. It does not cover the figures or captions.
