export type DetectedTermHit = {
  term: string;
  rects: DOMRect[];
  range: Range;
};

const TOKEN_CHAR_RE = /[가-힣A-Za-z0-9]/;

const MULTI_PARTICLES = [
  "으로부터",
  "로부터",
  "에서부터",
  "까지는",
  "까지도",
  "이라도",
  "에서는",
  "에서도",
  "으로는",
  "으로도",
  "에게서",
  "한테서",
  "이라고",
  "입니다",
  "에서는",
  "에게",
  "한테",
  "으로",
  "부터",
  "까지",
  "마저",
  "조차",
  "밖에",
  "처럼",
  "만큼",
  "보다",
  "에서",
  "이다",
  "이며",
  "이고",
  "이나",
  "거나",
  "에는",
  "에도",
  "와는",
  "과는",
  "라는",
  "이란",
  "란",
];

const SINGLE_PARTICLES = new Set([
  "을",
  "를",
  "이",
  "가",
  "은",
  "는",
  "의",
  "에",
  "와",
  "과",
  "로",
  "도",
  "만",
  "야",
]);

const PROTECTED_STEMS = [
  "권리",
  "법리",
  "순위",
  "대위",
  "명의",
  "협의",
  "이의",
  "합의",
  "선의",
  "악의",
  "주의",
  "명도",
  "인도",
  "매도",
  "양도",
  "한도",
  "용도",
  "제도",
  "소유",
  "점유",
  "공유",
  "압류",
  "저당",
  "등기",
  "배당",
  "경매",
  "낙찰",
  "유찰",
  "입찰",
  "매각",
  "소멸",
  "말소",
  "인수",
  "전세",
  "임대",
  "임차",
  "보증",
  "변제",
  "대항",
  "지분",
  "신탁",
  "환매",
  "권",
];

function stripKoreanParticles(rawToken: string): { stem: string; length: number } {
  const token = rawToken.trim();
  if (token.length <= 1) return { stem: token, length: token.length };

  for (const particle of MULTI_PARTICLES) {
    if (token.length - particle.length >= 2 && token.endsWith(particle)) {
      return {
        stem: token.slice(0, token.length - particle.length),
        length: token.length - particle.length,
      };
    }
  }

  const lastChar = token.slice(-1);
  if (token.length >= 3 && SINGLE_PARTICLES.has(lastChar)) {
    const isProtected = PROTECTED_STEMS.some((suffix) => token.endsWith(suffix));
    if (!isProtected) {
      return {
        stem: token.slice(0, -1),
        length: token.length - 1,
      };
    }
  }

  return { stem: token, length: token.length };
}

function getCaretNodeAndOffset(clientX: number, clientY: number): { node: Node; offset: number } | null {
  const doc = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };

  if (typeof doc.caretRangeFromPoint === "function") {
    const range = doc.caretRangeFromPoint(clientX, clientY);
    if (range) return { node: range.startContainer, offset: range.startOffset };
  }

  if (typeof doc.caretPositionFromPoint === "function") {
    const pos = doc.caretPositionFromPoint(clientX, clientY);
    if (pos) return { node: pos.offsetNode, offset: pos.offset };
  }

  return null;
}

function rectDistanceToPoint(rect: DOMRect, x: number, y: number): number {
  const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
  const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
  return Math.hypot(dx, dy);
}

export function detectTermAtPoint(
  clientX: number,
  clientY: number,
  knownTerms: string[],
): DetectedTermHit | null {
  const caret = getCaretNodeAndOffset(clientX, clientY);
  if (!caret) return null;

  const { node, offset } = caret;
  if (node.nodeType !== Node.TEXT_NODE || !node.textContent) return null;

  const parentEl = node.parentElement;
  if (!parentEl || !parentEl.closest('[data-glossary-text="true"]')) return null;
  if (parentEl.closest('[aria-hidden="true"]')) return null;

  const text = node.textContent;
  if (!text.trim()) return null;

  let probeIndex = Math.min(Math.max(0, offset), text.length - 1);
  if (!TOKEN_CHAR_RE.test(text[probeIndex])) {
    if (probeIndex > 0 && TOKEN_CHAR_RE.test(text[probeIndex - 1])) {
      probeIndex -= 1;
    } else if (probeIndex + 1 < text.length && TOKEN_CHAR_RE.test(text[probeIndex + 1])) {
      probeIndex += 1;
    } else {
      return null;
    }
  }

  let tokenStart = probeIndex;
  while (tokenStart > 0 && TOKEN_CHAR_RE.test(text[tokenStart - 1])) {
    tokenStart -= 1;
  }

  let tokenEnd = probeIndex + 1;
  while (tokenEnd < text.length && TOKEN_CHAR_RE.test(text[tokenEnd])) {
    tokenEnd += 1;
  }

  const rawToken = text.slice(tokenStart, tokenEnd);
  if (!rawToken || /^\d+$/.test(rawToken) || rawToken.length < 2) return null;

  // Verify the pointer/lens is genuinely near the detected token's rendered box.
  const probeRange = document.createRange();
  probeRange.setStart(node, tokenStart);
  probeRange.setEnd(node, tokenEnd);
  const probeRects = Array.from(probeRange.getClientRects());
  if (probeRects.length === 0) return null;
  const minDist = Math.min(...probeRects.map((rect) => rectDistanceToPoint(rect, clientX, clientY)));
  if (minDist > 16) return null;

  let highlightStart = tokenStart;
  let highlightEnd = tokenEnd;
  let matchedTerm = "";

  // First prefer known glossary terms overlapping the inspected offset inside the token.
  const relOffset = probeIndex - tokenStart;
  for (const candidate of knownTerms) {
    if (!candidate || candidate.length < 2 || candidate.length > rawToken.length) continue;
    let searchFrom = 0;
    while (searchFrom <= rawToken.length - candidate.length) {
      const idx = rawToken.indexOf(candidate, searchFrom);
      if (idx === -1) break;
      if (relOffset >= idx && relOffset < idx + candidate.length) {
        matchedTerm = candidate;
        highlightStart = tokenStart + idx;
        highlightEnd = tokenStart + idx + candidate.length;
        break;
      }
      searchFrom = idx + 1;
    }
    if (matchedTerm) break;
  }

  if (!matchedTerm) {
    const { stem, length } = stripKoreanParticles(rawToken);
    if (stem.length < 2 || /^\d+$/.test(stem)) return null;
    matchedTerm = stem;
    highlightStart = tokenStart;
    highlightEnd = tokenStart + length;
  }

  const highlightRange = document.createRange();
  highlightRange.setStart(node, highlightStart);
  highlightRange.setEnd(node, highlightEnd);
  const rects = Array.from(highlightRange.getClientRects()).filter(
    (rect) => rect.width > 0 && rect.height > 0,
  );

  if (rects.length === 0) return null;

  return {
    term: matchedTerm,
    rects,
    range: highlightRange,
  };
}
