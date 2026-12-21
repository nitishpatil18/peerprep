import Session from "../models/Session.js";
import SessionFeedback from "../models/SessionFeedback.js";
import { updateSkillRatings } from "../services/skillRatingService.js";

const ALLOWED_DIFFICULTY = ["too_easy", "right", "too_hard"];

/**
 * Dependencies are injected so the handlers can be tested without a database.
 *
 * Rules:
 * - skill ratings change only on the first submission per session and rater.
 *   editing feedback later updates what is stored but does not touch ratings
 *   (resubmitting used to re-apply the change every time, so a user could
 *   push ratings anywhere)
 * - the stars a rater gives move the *rated partner's* skill ratings, not
 *   the rater's own (they used to raise the rater's own rating)
 * - the difficulty answer moves the rater's own ratings
 */
export function createFeedbackHandlers({ Session, SessionFeedback, updateSkillRatings }) {
  async function submitFeedback(req, res) {
    const { sessionId } = req.params;
    const { peerRating, difficultyRating, notes } = req.body || {};

    if (!Number.isInteger(peerRating) || peerRating < 1 || peerRating > 5) {
      return res.status(400).json({ error: "peerRating must be 1-5 integer" });
    }
    if (!ALLOWED_DIFFICULTY.includes(difficultyRating)) {
      return res.status(400).json({ error: "invalid difficultyRating" });
    }

    const session = await Session.findById(sessionId);
    if (!session) return res.status(404).json({ error: "session not found" });

    const participantIds = session.participants.map((p) => p.toString());
    if (!participantIds.includes(req.user.id)) {
      return res.status(403).json({ error: "not a participant of this session" });
    }
    const peerId = participantIds.find((pid) => pid !== req.user.id);
    if (!peerId) {
      return res.status(400).json({ error: "no peer in session" });
    }

    const fields = {
      peerRating,
      difficultyRating,
      notes: typeof notes === "string" ? notes.slice(0, 500) : "",
    };

    const existing = await SessionFeedback.findOne({ session: sessionId, rater: req.user.id });
    if (existing) {
      existing.set(fields);
      await existing.save();
      return res.json({ feedback: existing, skillUpdates: [] });
    }

    let feedback;
    try {
      feedback = await SessionFeedback.create({
        session: sessionId,
        rater: req.user.id,
        ratee: peerId,
        ...fields,
        questionSlug: session.finalQuestionSlug || null,
      });
    } catch (e) {
      // two requests raced past the check above; the unique index caught it
      if (e?.code === 11000) {
        return res.status(409).json({ error: "feedback was just submitted, please reload" });
      }
      throw e;
    }

    const questionSlug = session.finalQuestionSlug;
    await updateSkillRatings(peerId, { peerRating, questionSlug });
    const skillUpdates = await updateSkillRatings(req.user.id, { difficultyRating, questionSlug });

    res.json({ feedback, skillUpdates });
  }

  async function getMyFeedbackForSession(req, res) {
    const { sessionId } = req.params;
    const feedback = await SessionFeedback.findOne({
      session: sessionId,
      rater: req.user.id,
    });
    res.json({ feedback: feedback || null });
  }

  return { submitFeedback, getMyFeedbackForSession };
}

export const { submitFeedback, getMyFeedbackForSession } = createFeedbackHandlers({
  Session,
  SessionFeedback,
  updateSkillRatings,
});
