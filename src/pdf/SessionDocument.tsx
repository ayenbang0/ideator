/**
 * The whole brainstorm as a printable document, in the order of
 * docs/design.md ("PDF"): a cover carrying the starting prompt and the
 * growth-ring cross-section of the session; then the finished idea in
 * the user's words (or that it is not written yet); the ideas captured,
 * each naming its round; the full history by stage; every pivot.
 *
 * Method titles, book pages and step prompts come from `methodById`, and
 * answers are drawn from `describeAnswer` blocks. The session schema
 * rejects unknown method ids on load, so lookups here never fall back.
 *
 * Layout: a field notebook. Birch paper, hairlines between sections, a
 * short stage-coloured tick over each heading, and one thin bark strip
 * at the top of the cover. No boxes, badges or filled panels.
 */
import { Circle, Document, Image, Line, Page, Path, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import type { ReactElement } from "react";
import { LOGO } from "../components/Logo";
import { methodById } from "../engine/catalog";
import { describeAnswer } from "../engine/describe-answer";
import { STAGES, STAGE_LABELS, type Stage } from "../engine/method";
import { finalRound, type AnsweredRound, type Pivot, type Session } from "../engine/session";
import { ringsInput } from "../lib/rings";
import { AnswerBlocksView, KEEP_TOGETHER_CHARS } from "./answers";
import barkStripUrl from "./bark-strip.jpg";
import { FAMILY_BASE, registerPdfFonts } from "./fonts";
import { GrowthRingsPdf } from "./GrowthRingsPdf";
import { MarkdownPdf } from "./markdown";
import { RichText } from "./text";
import { ACCENT, AMBER, BORDER, INK, MUTED, PAPER, STAGE_COLORS, WOOD, WOOD_DEEP } from "./theme";

registerPdfFonts();

/**
 * The bark strip image for the current runtime.
 * Browser: the bundled asset URL. Node (tests, sample renders): the
 * absolute path of the JPEG beside this module, opened from disk.
 */
function barkStripSrc(): string {
  if (typeof window !== "undefined") {
    // Next types bundled image imports as StaticImageData; bundlers hand
    // this module the asset URL string at runtime.
    const imported: unknown = barkStripUrl;
    if (typeof imported === "string") return imported;
    if (imported !== null && typeof imported === "object" && "src" in imported && typeof imported.src === "string") {
      return imported.src;
    }
    throw new Error("Bundled bark strip asset has no URL");
  }
  // file:// URL: the image loader fetches the source, so a bare
  // filesystem path fails where a file URL embeds.
  return new URL("./bark-strip.jpg", import.meta.url).href;
}

const styles = StyleSheet.create({
  page: { padding: 44, backgroundColor: PAPER, fontFamily: [FAMILY_BASE], fontSize: 10, color: INK },
  coverBark: { position: "absolute", top: 0, left: 0, width: 596, height: 12 },
  coverWrap: { flexGrow: 1 },
  coverHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", marginBottom: 8 },
  coverDate: { fontFamily: [FAMILY_BASE], fontSize: 9, color: MUTED },
  coverRule: { borderBottomWidth: 1, borderColor: BORDER, marginBottom: 34 },
  coverTitle: { fontFamily: [FAMILY_BASE], fontSize: 30, fontWeight: 800, lineHeight: 1.18, color: INK, marginBottom: 12 },
  coverSub: { fontFamily: [FAMILY_BASE], fontSize: 11, color: MUTED, marginBottom: 40 },
  coverBody: { flexDirection: "row" },
  legend: { flex: 1, marginLeft: 20, alignSelf: "center" },
  legendRow: { flexDirection: "row", alignItems: "center", marginBottom: 9 },
  legendSwatch: { width: 24, height: 3, marginRight: 10 },
  legendLabel: { fontFamily: [FAMILY_BASE], fontSize: 10, color: INK, flex: 1 },
  legendCount: { fontFamily: [FAMILY_BASE], fontSize: 9, color: MUTED },
  legendRule: { borderBottomWidth: 1, borderColor: BORDER, marginVertical: 8 },
  legendNote: { fontFamily: [FAMILY_BASE], fontSize: 9.5, color: MUTED, lineHeight: 1.4 },
  coverFoot: { borderTopWidth: 1, borderColor: BORDER, paddingTop: 10, marginTop: 44 },
  coverFootText: { fontFamily: [FAMILY_BASE], fontSize: 9.5, color: MUTED },
  // lineHeight lives on content, not `page`: react-pdf overflows ("unsupported
  // number") when the fixed page-number text inherits it on a multi-page export.
  content: { lineHeight: 1.45 },
  tick: { width: 28, height: 3, marginBottom: 6 },
  h1: { fontFamily: [FAMILY_BASE], fontSize: 17, fontWeight: 800, lineHeight: 1.25, color: INK },
  h1Rule: { borderBottomWidth: 1, borderColor: BORDER, marginTop: 8, marginBottom: 12 },
  section: { marginBottom: 20 },
  h2: { fontFamily: [FAMILY_BASE], fontSize: 12.5, fontWeight: 700, lineHeight: 1.3, marginTop: 14, marginBottom: 4 },
  body: { fontFamily: [FAMILY_BASE], fontSize: 10, lineHeight: 1.45, color: INK },
  muted: { fontFamily: [FAMILY_BASE], fontSize: 9.5, color: MUTED },
  lead: { fontFamily: [FAMILY_BASE], fontSize: 10.5, lineHeight: 1.45, color: INK, marginBottom: 6 },
  meta: { fontFamily: [FAMILY_BASE], fontSize: 8.5, color: MUTED, marginBottom: 4 },
  skipped: { fontFamily: [FAMILY_BASE], fontSize: 10, fontWeight: 700, color: INK, marginBottom: 2 },
  round: { marginBottom: 14 },
  stepPrompt: { fontFamily: [FAMILY_BASE], fontSize: 10, fontWeight: 700, color: INK, marginTop: 8, marginBottom: 3 },
  ideaRow: { flexDirection: "row", marginBottom: 6 },
  ideaNum: { fontFamily: [FAMILY_BASE], fontSize: 10, fontWeight: 700, color: ACCENT, width: 22 },
  ideaBody: { flex: 1 },
  ideaSource: { fontFamily: [FAMILY_BASE], fontSize: 8.5, color: MUTED, marginTop: 1 },
  pivotFirst: { marginBottom: 14 },
  pivot: { borderTopWidth: 1, borderColor: BORDER, paddingTop: 10, marginBottom: 14 },
  pivotHead: { flexDirection: "row", alignItems: "center", marginBottom: 4 },
  knot: { width: 8, height: 8, borderRadius: 4, backgroundColor: WOOD_DEEP, borderWidth: 1.2, borderColor: AMBER, marginRight: 8 },
  footer: {
    position: "absolute",
    bottom: 24,
    left: 44,
    right: 44,
    borderTopWidth: 1,
    borderColor: BORDER,
    paddingTop: 6,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  footerText: { fontFamily: [FAMILY_BASE], fontSize: 8, color: MUTED },
});

/** `2026-12-28 11:43` from an ISO timestamp; the raw string when not ISO. */
function formatWhen(iso: string): string {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(iso) ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}` : iso;
}

/** `3 rounds`, `1 pivot`: a count with its noun, pluralised. */
function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

const TRIGGER_LABELS: Record<Pivot["trigger"], string> = {
  "stuck-streak": "Stuck streak",
  agent: "Agent suggestion",
  user: "You asked for another angle",
};

/** A section heading: short coloured tick, display type, hairline. */
function SectionHeading({ title, color }: { title: string; color: string }): ReactElement {
  return (
    <View>
      <View style={[styles.tick, { backgroundColor: color }]} />
      <RichText display style={styles.h1}>
        {title}
      </RichText>
      <View style={styles.h1Rule} />
    </View>
  );
}

function AssessmentLine({ round }: { round: AnsweredRound }): ReactElement {
  if (round.assessment === null) {
    return <RichText style={styles.muted}>Not judged yet.</RichText>;
  }
  const verdict =
    round.assessment.productive === null
      ? "No judgment — nothing to judge"
      : round.assessment.productive
        ? "Productive"
        : "Not productive";
  return (
    <View style={{ marginTop: 6 }} wrap={round.assessment.reason.length > KEEP_TOGETHER_CHARS}>
      <RichText style={styles.stepPrompt}>{verdict}</RichText>
      <MarkdownPdf source={round.assessment.reason} style={styles.body} />
    </View>
  );
}

/**
 * Steps of a round: prompts from the method, answers drawn as blocks.
 * @precondition `round.methodId` is in the catalog (enforced by the
 *   session schema); answers keyed by steps the method no longer has are
 *   still drawn, without a prompt heading.
 * @param prompts false leaves the step prompts out (the answers' own
 *   labels carry the meaning).
 */
function RoundSteps({ round, prompts = true }: { round: AnsweredRound; prompts?: boolean }): ReactElement {
  const method = methodById(round.methodId);
  if (round.skipped) {
    return (
      <View>
        <RichText style={styles.skipped}>Skipped — this question was skipped.</RichText>
      </View>
    );
  }
  const known = new Set(method.steps.map((s) => s.id));
  return (
    <View>
      {method.steps.map((step) => {
        const answer = round.answers[step.id];
        // A photo or sketch step is kept on one page when the group is
        // page-sized: left free to split, its prompt can orphan at a
        // page foot and react-pdf then drops the answer blocks after it.
        const keepTogether =
          step.format.kind === "sketch" ||
          (step.format.kind === "photos" && answer?.kind === "photos" && answer.items.length <= 3);
        return (
          <View key={step.id} wrap={!keepTogether}>
            {prompts && <RichText style={styles.stepPrompt}>{step.prompt}</RichText>}
            {answer === undefined ? (
              <Text style={styles.muted}>(no answer)</Text>
            ) : (
              <AnswerBlocksView blocks={describeAnswer(answer, step.format)} />
            )}
          </View>
        );
      })}
      {Object.entries(round.answers)
        .filter(([stepId]) => !known.has(stepId))
        .map(([stepId, answer]) => (
          <View key={stepId}>
            <AnswerBlocksView blocks={describeAnswer(answer)} />
          </View>
        ))}
    </View>
  );
}

/** One answered round: method, pages, stage, lead, steps and judgment. */
function RoundBlock({ round }: { round: AnsweredRound }): ReactElement {
  const method = methodById(round.methodId);
  return (
    <View style={styles.round}>
      {/* Kept with what follows, so a title never ends a page alone. */}
      <View wrap={false} minPresenceAhead={70}>
        <RichText display style={styles.h2}>
          {method.title}
        </RichText>
        <RichText style={styles.meta}>{`${method.source.pages} · ${method.source.chapter} — ${STAGE_LABELS[round.stage]} — ${formatWhen(round.askedAt)}`}</RichText>
        <MarkdownPdf source={round.lead} style={styles.lead} />
      </View>
      <RoundSteps round={round} />
      <AssessmentLine round={round} />
    </View>
  );
}

function FinishedIdea({ session }: { session: Session }): ReactElement {
  const round = finalRound(session);
  if (round === null) {
    return (
      <View style={styles.section}>
        <SectionHeading title="Your finished idea" color={AMBER} />
        <Text style={styles.body}>No finished idea has been written yet.</Text>
      </View>
    );
  }
  return (
    <View style={styles.section}>
      <SectionHeading title="Your finished idea" color={AMBER} />
      <RoundSteps round={round} prompts={false} />
    </View>
  );
}

function CapturedIdeas({ session }: { session: Session }): ReactElement {
  if (session.ideas.length === 0) {
    return (
      <View style={styles.section}>
        <SectionHeading title="Ideas captured" color={ACCENT} />
        <Text style={styles.body}>No ideas have been captured yet.</Text>
      </View>
    );
  }
  const byId = new Map(session.history.map((r) => [r.id, r]));
  return (
    <View style={styles.section}>
      <SectionHeading title="Ideas captured" color={ACCENT} />
      {session.ideas.map((idea, i) => {
        const round = byId.get(idea.roundId);
        const source =
          round === undefined
            ? "from a round that is no longer in the history"
            : `from “${methodById(round.methodId).title}” · ${formatWhen(round.askedAt)}`;
        return (
          <View key={idea.id} style={styles.ideaRow} wrap={false}>
            <Text style={styles.ideaNum}>{`${i + 1}.`}</Text>
            <View style={styles.ideaBody}>
              <RichText style={styles.body}>{idea.quote}</RichText>
              <RichText style={styles.ideaSource}>{source}</RichText>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function HistoryByStage({ session }: { session: Session }): ReactElement {
  return (
    <View style={styles.section}>
      <SectionHeading title="The brainstorm, by stage" color={ACCENT} />
      {STAGES.map((stage: Stage) => {
        const rounds = session.history.filter((r) => r.stage === stage);
        if (rounds.length === 0) return null;
        return (
          <View key={stage}>
            <View wrap={false} minPresenceAhead={180}>
              <View style={[styles.tick, { backgroundColor: STAGE_COLORS[stage], marginTop: 10 }]} />
              <RichText display style={styles.h1}>
                {STAGE_LABELS[stage]}
              </RichText>
            </View>
            {rounds.map((round) => (
              <RoundBlock key={round.id} round={round} />
            ))}
          </View>
        );
      })}
      {session.history.length === 0 && <Text style={styles.body}>No rounds have been answered yet.</Text>}
      {session.pending !== null && (
        <View style={styles.round}>
          <SectionHeading title="Current question" color={STAGE_COLORS[session.pending.stage]} />
          <RichText display style={styles.h2}>
            {methodById(session.pending.methodId).title}
          </RichText>
          <RichText style={styles.meta}>{`${STAGE_LABELS[session.pending.stage]} — awaiting your answer`}</RichText>
          <MarkdownPdf source={session.pending.lead} style={styles.lead} />
          {methodById(session.pending.methodId).steps.map((step) => (
            <RichText key={step.id} style={styles.stepPrompt}>
              {step.prompt}
            </RichText>
          ))}
        </View>
      )}
    </View>
  );
}

function Pivots({ session }: { session: Session }): ReactElement {
  if (session.pivots.length === 0) {
    return (
      <View style={styles.section}>
        <SectionHeading title="Pivots" color={WOOD} />
        <Text style={styles.body}>The brainstorm never changed direction.</Text>
      </View>
    );
  }
  return (
    <View style={styles.section}>
      <SectionHeading title="Pivots" color={WOOD} />
      {session.pivots.map((pivot, i) => (
        <View key={i} style={i === 0 ? styles.pivotFirst : styles.pivot}>
          <View style={styles.pivotHead}>
            <View style={styles.knot} />
            <RichText display style={styles.h2}>
              {`Pivot ${i + 1} — ${TRIGGER_LABELS[pivot.trigger]}`}
            </RichText>
          </View>
          <MarkdownPdf source={pivot.reason} style={styles.body} />
          <RichText style={styles.meta}>{`${methodById(pivot.fromMethodId).title} → ${methodById(pivot.toMethodId).title}`}</RichText>
        </View>
      ))}
    </View>
  );
}

/** The logo lockup, `height` points tall, in the PDF palette. */
function LogoPdf({ height }: { height: number }): ReactElement {
  return (
    <Svg width={(height * LOGO.width) / LOGO.height} height={height} viewBox={`0 0 ${LOGO.width} ${LOGO.height}`}>
      <Path d={LOGO.trunk} fill={ACCENT} />
      {LOGO.letters.map((d) => (
        <Path key={d} d={d} fill={ACCENT} fillRule="evenodd" />
      ))}
      <Path d={LOGO.body} fill={INK} fillRule="evenodd" />
      <Path d={LOGO.foot} fill={INK} />
      <Path d={LOGO.crest} fill={AMBER} />
    </Svg>
  );
}

/**
 * The cover: the starting prompt large, and the session's growth rings
 * drawn fine-line beside a plain legend. One thin bark strip along the
 * top edge is the only texture; the page itself stays bare paper.
 */
function Cover({ session }: { session: Session }): ReactElement {
  const inputs = ringsInput(session);
  const pivots = inputs.filter((r) => r.pivot).length;
  const skipped = inputs.filter((r) => r.skipped).length;
  const present = STAGES.filter((stage) => inputs.some((r) => r.stage === stage));
  return (
    <Page size="A4" style={styles.page}>
      <Image src={barkStripSrc()} style={styles.coverBark} />
      <View style={styles.coverWrap}>
        <View style={styles.coverHead}>
          <LogoPdf height={32} />
          <Text style={styles.coverDate}>{formatWhen(session.createdAt)}</Text>
        </View>
        <View style={styles.coverRule} />
        <RichText display wholeWords style={styles.coverTitle}>
          {session.prompt}
        </RichText>
        <RichText style={styles.coverSub}>
          {`Ideator brainstorm · started ${formatWhen(session.createdAt)} — ${count(inputs.length, "round")} grown, ${count(pivots, "pivot")}`}
        </RichText>
        {/* The open ground between title and rings is deliberate. */}
        <View style={{ flexGrow: 1 }} />
        <View style={styles.coverBody}>
          <GrowthRingsPdf rounds={inputs} size={290} />
          <View style={styles.legend}>
            {inputs.length === 0 ? (
              <Text style={styles.legendNote}>No rings yet. Every answered question grows one here.</Text>
            ) : (
              <>
                {present.map((stage) => (
                  <View key={stage} style={styles.legendRow}>
                    <View style={[styles.legendSwatch, { backgroundColor: STAGE_COLORS[stage] }]} />
                    <Text style={styles.legendLabel}>{STAGE_LABELS[stage]}</Text>
                    <Text style={styles.legendCount}>{count(inputs.filter((r) => r.stage === stage).length, "round")}</Text>
                  </View>
                ))}
                {pivots > 0 && (
                  <View style={styles.legendRow}>
                    <Svg width={14} height={14} viewBox="0 0 14 14">
                      <Circle cx={7} cy={7} r={4} fill={WOOD_DEEP} stroke={AMBER} strokeWidth={1.2} />
                    </Svg>
                    <View style={{ width: 10 }} />
                    <Text style={styles.legendLabel}>A knot — the brainstorm changed direction</Text>
                    <Text style={styles.legendCount}>{count(pivots, "pivot")}</Text>
                  </View>
                )}
                {skipped > 0 && (
                  <View style={styles.legendRow}>
                    <Svg width={24} height={6} viewBox="0 0 24 6">
                      <Line x1={0} y1={3} x2={24} y2={3} stroke={WOOD} strokeWidth={1.4} strokeDasharray="4 3" />
                    </Svg>
                    <View style={{ width: 10 }} />
                    <Text style={styles.legendLabel}>Dashed — a round was skipped</Text>
                    <Text style={styles.legendCount}>{count(skipped, "round")}</Text>
                  </View>
                )}
                <View style={styles.legendRule} />
                <Text style={styles.legendNote}>One ring for every question you answered. The record follows.</Text>
              </>
            )}
          </View>
        </View>
        <View style={styles.coverFoot}>
          <Text style={styles.coverFootText}>
            Inside: your finished idea, the ideas you captured, every round by stage, and the pivots.
          </Text>
        </View>
      </View>
    </Page>
  );
}

/**
 * The export document for one session. Pure: renders only from `session`.
 * Contains no API key, token or provider credential (the session holds none).
 */
export function SessionDocument({ session }: { session: Session }): ReactElement {
  return (
    <Document title={session.prompt} author="Ideator">
      <Cover session={session} />
      <Page size="A4" style={styles.page}>
        <View style={styles.content}>
          <FinishedIdea session={session} />
          <CapturedIdeas session={session} />
          <HistoryByStage session={session} />
          <Pivots session={session} />
        </View>
        <View style={styles.footer} fixed>
          <Text style={styles.footerText}>Ideator brainstorm</Text>
          <Text style={styles.footerText} render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
