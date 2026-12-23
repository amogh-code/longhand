# Longhand

**[Put your handwriting on the table](https://amogh-code.github.io/longhand/)**

![A gauge laid on a handwritten letter](docs/shots/lean.png)

See-through gauges measure a page of handwriting. A decision model weighs what the classic handwriting books say it means, with your own ink as the evidence. No AI, and the page never leaves your device.

Built by Amogh Sai Krishnan. Part of [All my cool projects](https://amogh-code.github.io/).

## How accurate is it?

Two different questions.

**The measuring: good, and tested.**

| Checked on | Result |
|---|---|
| Lean, pages with known answers | 1.3 to 1.6° median error |
| Letter height | about 0.1 mm |
| Line slope | 0.1 to 0.3° |
| t-bar height | 3% of the stem |
| Word breaks, photos of real notes (GNHK) | 9 in 10 found |
| Same writer picked first among 279 other pages | 98 of 110 (89%) |
| The same, scales learned on other writers only | 89% |

Weak spots: it misses some t-bars and i-dots in photos, open or closed ovals are hard to tell in small writing, and it knows Latin letters only.

**The meaning: not supported by science.** Across 17 studies graphologists did about as well as people without training (Neter & Ben-Shakhar 1989). Of 119 predictions, 6 came true and 5 came out backwards (Tett & Palmer 1997). The app shows this as a picture. Do not use it to hire, judge or diagnose anyone. Claims about illness, crime, dishonesty and sexuality are left out.

## How it decides

1. **Measure**: about 60 numbers, each with its error.
2. **Signs**: each number becomes a sign (106 of them) that fades in as it passes a limit.
3. **Rules**: 116 rules, each with a book and page, push 18 traits one way or the other. Signs made by the same movement share their weight.
4. **Doubt**: the page is measured again 240 times with its error added, and each kind of evidence is taken away once.
5. **Verdict**: settled only if two kinds of evidence agree and 88% of repeats land on the same side. Else leaning, or open.
6. **What next**: it works out which extra fact would settle most, and asks for that.

Settled traits land on the same side on the writer's second page 96% of the time.

## Run it

```
npm install
npm run build     # writes docs/play.html, one file, works offline
npm test
```

`src/engine` measures, `src/model` decides, `src/ui` draws, `tools` holds the accuracy checks.

## Sources

- Karen Amend & Mary S. Ruiz, *Handwriting Analysis: The Complete Basic Book* (1980)
- Michelle Dresbold & James Kwalwasser, *Sex, Lies, and Handwriting* (2006)
- Bart A. Baggett, *The Secrets to Making Love Happen*
- [Neter & Ben-Shakhar 1989](https://cris.huji.ac.il/en/publications/the-predictive-validity-of-graphological-inferences-a-meta-analyt/), [Tett & Palmer 1997](https://acnpsearch.tweb-dev.unibo.it/singlejournalindex/2420675), [Dazzi & Pedrabissi 2009](https://doi.org/10.2466/PR0.105.F.1255-1268)
- [GNHK](https://github.com/GoodNotes/GNHK-dataset) (Lee, Chung & Lee 2021, CC BY 4.0): test photos and the three samples. IAM Handwriting Database: test pages, not included here.
- [Routed Gothic](https://webonastick.com/fonts/routed-gothic/) by Darren Embry (SIL OFL)

## The start page

`index.html` is the start page: what this is, how to use it, then Start. The project itself is `play.html` beside it. The start page is written by [`start/make.mjs`](https://github.com/amogh-code/amogh-code.github.io/tree/main/start) in the home page repo, so change it there. Links with a `?` or `#` skip straight to `play.html`.
