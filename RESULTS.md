# Results: AI features with structured output

Features: summary, chapters, flashcards, clickbait. Each is run on 3 synthetic video transcripts (`bench/tasks.mjs`) per model, with the same prompt, schema, validator and one retry for every model. Run on 2026-12-18 with `node bench/run.mjs` on the Gemini free tier.

## Overall (run 1, 3 videos x 4 features per model)
| Model | Completed runs | Success | Valid JSON on first try | Service errors (Google 503) | Paid-tier cost of this run |
|---|---|---|---|---|---|
| gemini-3.8-flash | 8 of 12 | 8/8 | 8/8 | 4 | $0.0180 |
| gemini-3.1-flash-lite | 12 of 12 | 12/12 | 9/12 | 0 | $0.0088 |

Average time for a complete reply: **3.1 Flash-Lite 2.0 s**; **3.8 Flash 14-41 s** (a thinking model; its average of 29.3 s in the raw log also includes time spent on the failed Google 503 calls, so treat it as an upper bound).

**Reading the Flash row:** 4 of its 12 runs got no reply from Google at all (HTTP 503, "This model is currently experiencing high demand"). The first version of the benchmark counted those as failures (8/12). They say nothing about the model, so they are reported as service errors. Every Flash run that did complete passed and was valid on the first try. I did not re-run them, to keep the free daily quota (3.8 Flash allows 20 requests a day). Flash-Lite needed the one allowed retry for the summary feature on all 3 videos, which is the validation and retry loop doing its job.

## By feature (raw log from run 1)
| Feature | Model | Success | Valid on first try | Avg latency | Notes |
|---|---|---|---|---|---|
| summary | 3.8 Flash | 2/2 | 2/2 | 41.5 s | 1 service error |
| summary | 3.1 Flash-Lite | 3/3 | 0/3 | 3.1 s | needed the retry every time |
| chapters | 3.8 Flash | 2/2 | 2/2 | 25.8 s | 1 service error |
| chapters | 3.1 Flash-Lite | 3/3 | 3/3 | 2.3 s | |
| flashcards | 3.8 Flash | 1/1 | 1/1 | 13.6 s | 2 service errors |
| flashcards | 3.1 Flash-Lite | 3/3 | 3/3 | 1.7 s | |
| clickbait | 3.8 Flash | 3/3 | 3/3 | 36.3 s | |
| clickbait | 3.1 Flash-Lite | 3/3 | 3/3 | 0.9 s | |

**Takeaway:** on this task set, 3.1 Flash-Lite is about 10-20x faster and cheaper per call with the same success rate, but it more often needs the retry to produce valid JSON. 3.8 Flash was valid first time whenever Google answered, but is slow and has a far smaller free quota (20 a day vs 500).

**Success** = valid against the schema (after at most one retry) *and* a content check passed: expected keywords present, timestamps in order, chapters/flashcards cover the topic, clickbait score on the right side for a plain vs an exaggerated title.
**Valid JSON on first try** = passed schema validation and our extra rules without needing the retry.
**Cost** uses the list prices in `bench/run.mjs`; the free tier costs nothing.

## Run notes
Both models finished every planned run.

Free-tier limits used for pacing (AI Studio, this project): 3.8 Flash 5 RPM / 20 RPD, 3.1 Flash-Lite 15 RPM / 500 RPD.

## Failures (as logged by run 1; all four are Google 503 service errors, not model failures)
- gemini-3.8-flash / summary / Python list comprehensions explained: Gemini 503: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.
- gemini-3.8-flash / chapters / Python list comprehensions explained: Gemini 503: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.
- gemini-3.8-flash / flashcards / Python list comprehensions explained: Gemini 503: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.
- gemini-3.8-flash / flashcards / Why the Roman Empire fell: Gemini 503: This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.

## Example outputs
**summary** (gemini-3.8-flash, "How to feed a sourdough starter")
```json
{
  "title": "How to feed a sourdough starter",
  "summary": "Learn how to maintain a healthy sourdough starter with proper feeding ratios, discarding practices, and storage tips. The guide covers feeding schedules for both room temperature and refrigerated starters, how to identify signs of health and activity, and when the starter is ready for baking.",
  "key_points": [
    {
      "timestamp_seconds": 20,
      "point": "Feed the starter using equal weights of flour and water."
    },
    {
      "timestamp_seconds": 40,
      "point": "Discard most of the starter before adding each new feeding."
    },
    {
      "timestamp_seconds": 60,
      "point": "Feed twice a day at room temperature, or once a week if stored in the refrigerator."
    },
    {
      "timestamp_seconds": 100,
      "point": "A healthy, active starter should double in size within six hours of feeding."
    },
    {
      "timestamp_seconds": 140,
      "point": "Keep the starter in a clean jar with a loose lid to allow gases to vent."
    },
    {
      "timestamp_seconds": 180,
      "point": "Wait until the starter doubles reliably before baking your first loaf."
    }
  ],
  "topics": [
    "Sourdough Starter",
    "Baking",
    "Fermentation",
    "Bread Making"
  ]
}
```

**chapters** (gemini-3.8-flash, "How to feed a sourdough starter")
```json
{
  "chapters": [
    {
      "start_seconds": 0,
      "title": "Introduction"
    },
    {
      "start_seconds": 20,
      "title": "Flour and Water Ratio"
    },
    {
      "start_seconds": 40,
      "title": "Discarding Before Feeding"
    },
    {
      "start_seconds": 60,
      "title": "Feeding Schedule: Counter vs. Fridge"
    },
    {
      "start_seconds": 100,
      "title": "Signs of a Healthy Starter"
    },
    {
      "start_seconds": 120,
      "title": "Dealing with Hooch"
    },
    {
      "start_seconds": 140,
      "title": "Jar and Lid Setup"
    },
    {
      "start_seconds": 180,
      "title": "When to Bake"
    }
  ]
}
```

**flashcards** (gemini-3.8-flash, "How to feed a sourdough starter")
```json
{
  "cards": [
    {
      "question": "What ratio of flour and water should be used when feeding a sourdough starter?",
      "answer": "Equal weights of flour and water.",
      "timestamp_seconds": 20,
      "difficulty": "easy"
    },
    {
      "question": "What must you do before every feeding of the starter?",
      "answer": "Discard most of the starter.",
      "timestamp_seconds": 40,
      "difficulty": "easy"
    },
    {
      "question": "How often should you feed a sourdough starter if it is kept on the counter?",
      "answer": "Twice a day.",
      "timestamp_seconds": 60,
      "difficulty": "medium"
    },
    {
      "question": "How often does a sourdough starter kept in the fridge need to be fed?",
      "answer": "Once a week.",
      "timestamp_seconds": 80,
      "difficulty": "easy"
    },
    {
      "question": "What is a key indicator of a healthy sourdough starter's rising time?",
      "answer": "It doubles in size within six hours.",
      "timestamp_seconds": 100,
      "difficulty": "medium"
    },
    {
      "question": "What action should you take if grey liquid forms on top of your starter?",
      "answer": "Pour the liquid off and feed the starter again.",
      "timestamp_seconds": 120,
      "difficulty": "hard"
    },
    {
      "question": "Why should you keep the lid loose on your sourdough starter jar?",
      "answer": "A loose lid allows gas to escape safely.",
      "timestamp_seconds": 140,
      "difficulty": "medium"
    },
    {
      "question": "When is a sourdough starter ready to be used for baking a loaf?",
      "answer": "Once it reliably doubles in size.",
      "timestamp_seconds": 180,
      "difficulty": "easy"
    }
  ]
}
```

**clickbait** (gemini-3.8-flash, "How to feed a sourdough starter")
```json
{
  "score": 0,
  "verdict": "honest",
  "reasons": [
    "The video directly explains how to feed and maintain a sourdough starter, fulfilling the title completely."
  ],
  "honest_title": "How to Feed and Maintain a Sourdough Starter"
}
```
