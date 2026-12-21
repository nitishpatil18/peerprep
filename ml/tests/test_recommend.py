import pytest
from fastapi.testclient import TestClient

import main

client = TestClient(main.app)


def q(slug, topics, difficulty="medium", title=None, statement="solve it"):
    return {
        "slug": slug,
        "title": title or slug.replace("-", " "),
        "topics": topics,
        "difficulty": difficulty,
        "statement": statement,
    }


QUESTIONS = [
    q("two-sum", ["arrays", "hashing"], "easy"),
    q("lru-cache", ["design", "hashing"], "medium"),
    q("word-ladder", ["graphs", "bfs"], "hard"),
    q("coin-change", ["dp"], "medium"),
    q("tree-depth", ["trees"], "easy"),
]


@pytest.fixture(autouse=True)
def fresh_cache():
    main._vectorizer = None
    main._question_matrix = None
    main._question_texts = []
    yield


def recommend(**body):
    body.setdefault("questions", QUESTIONS)
    res = client.post("/recommend", json=body)
    assert res.status_code == 200, res.text
    return res.json()


def test_health_reports_cache_state():
    assert client.get("/health").json() == {"ok": True, "model_loaded": False, "cached": 0}
    recommend()
    assert client.get("/health").json() == {"ok": True, "model_loaded": True, "cached": len(QUESTIONS)}


def test_weak_topic_question_ranks_first():
    out = recommend(skillRatings=[{"topic": "dp", "rating": 800}, {"topic": "arrays", "rating": 1300}])
    assert out["weak_topics"] == ["dp"]
    assert out["recommendations"][0]["slug"] == "coin-change"
    assert "targets weak area: dp" in out["recommendations"][0]["reasons"]


def test_attempted_questions_are_left_out():
    out = recommend(
        skillRatings=[{"topic": "dp", "rating": 800}],
        attemptedSlugs=["coin-change"],
    )
    assert "coin-change" not in [r["slug"] for r in out["recommendations"]]


def test_when_everything_is_attempted_it_still_answers():
    out = recommend(attemptedSlugs=[x["slug"] for x in QUESTIONS])
    assert len(out["recommendations"]) == min(5, len(QUESTIONS))


def test_top_k_limits_results_and_scores_are_sorted():
    out = recommend(topK=2)
    recs = out["recommendations"]
    assert len(recs) == 2
    assert recs[0]["score"] >= recs[1]["score"]


def test_no_ratings_falls_back_to_default_weak_topics():
    out = recommend()
    assert out["weak_topics"] == ["arrays", "dp", "trees"]


def test_all_ratings_above_1000_uses_the_three_lowest():
    ratings = [
        {"topic": "arrays", "rating": 1500},
        {"topic": "dp", "rating": 1100},
        {"topic": "trees", "rating": 1200},
        {"topic": "graphs", "rating": 1050},
    ]
    out = recommend(skillRatings=ratings)
    assert out["weak_topics"] == ["graphs", "dp", "trees"]


def test_low_rated_user_gets_easy_over_hard_in_the_same_topic():
    qs = [q("easy-dp", ["dp"], "easy"), q("hard-dp", ["dp"], "hard")]
    out = recommend(questions=qs, skillRatings=[{"topic": "dp", "rating": 700}])
    assert [r["slug"] for r in out["recommendations"]] == ["easy-dp", "hard-dp"]


def test_high_rated_user_gets_hard_over_easy_in_the_same_topic():
    qs = [q("easy-dp", ["dp"], "easy"), q("hard-dp", ["dp"], "hard")]
    out = recommend(questions=qs, skillRatings=[{"topic": "dp", "rating": 1300}, {"topic": "arrays", "rating": 900}])
    # dp is not weak here, arrays is, so topic overlap is 0 for both and difficulty decides
    assert out["recommendations"][0]["slug"] == "hard-dp"


def test_difficulty_fit_table():
    assert main.difficulty_fit("easy", 800) == 1.0
    assert main.difficulty_fit("hard", 1200) == 1.0
    assert main.difficulty_fit("medium", 1000) == 1.0
    assert main.difficulty_fit("weird", 1000) == 0.5


def test_edited_question_text_refits_the_vectorizer():
    recommend()
    first = main._question_matrix
    edited = [dict(x) for x in QUESTIONS]
    edited[0]["statement"] = "a completely different statement about pointers"
    recommend(questions=edited)
    assert main._question_matrix is not first


def test_same_questions_reuse_the_fitted_vectorizer():
    recommend()
    first = main._vectorizer
    recommend()
    assert main._vectorizer is first
