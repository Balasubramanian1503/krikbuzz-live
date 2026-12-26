
const blocked = [
  // Abusive language
  /\b(fuck|shit|bitch|asshole|cunt)\b/i,
  /\b(stupid|idiot|moron|dumb)\b/i,

  // Harassment
  /\b(hate you|you are useless|you are worthless)\b/i,

  // Direct threats
  /\b(i|i will|i'll|im going to|i am going to)\s+(kill|hurt|attack|beat|stab|shoot)\s+(you|him|her|them)\b/i,
  /\b(kill|hurt|attack|beat|stab|shoot)\s+(you|him|her|them)\b/i,
  /\b(death threat|threaten to kill|going to murder)\b/i,

  // Repeated character spam
  /(.)\1{7,}/i
];

export async function makeCommentary(ball: {
  batter: string;
  bowler: string;
  runs: number;
  wickets: number;
  kind: string;
  over: number;
  ball: number;
}): Promise<string> {
  const facts = `${ball.batter} faced ${ball.bowler}; ${ball.runs} run(s), ${ball.wickets} wicket(s), ${ball.kind}, over ${ball.over}.${ball.ball}.`;

  const key = process.env.GEMINI_API_KEY;

  if (!key) {
    if (ball.wickets) return 'WICKET! A breakthrough changes the innings.';
    if (ball.runs === 6) return 'SIX! That one clears the rope.';
    if (ball.runs === 4) return 'FOUR! Beautifully timed to the boundary.';
    return `${ball.runs} run(s) from the delivery. The innings moves on.`;
  }

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${key}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [{
              text: `Write one concise, factual cricket commentary line using only these facts. Do not add player statistics, match context or assumptions. Facts: ${facts}`
            }]
          }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 60
          }
        }),
        signal: AbortSignal.timeout(2500)
      }
    );

    if (!response.ok) return facts;

    const result: any = await response.json();
    return result.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || facts;
  } catch {
    return facts;
  }
}

export async function moderate(text: string): Promise<boolean> {
  const normalized = text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Deterministic moderation runs before the optional AI check.
  // Never allow a known blocked message just because AI is unavailable.
  if (blocked.some(pattern => pattern.test(normalized))) {
    return false;
  }

  const key = process.env.GEMINI_API_KEY;
  if (!key) return true;

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${key}`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          contents: [{
            parts: [{
              text: `Classify this cricket fan chat message.
Reply with exactly ALLOW or BLOCK.
Block hate, threats, harassment, sexual abuse and targeted slurs.
Message: ${normalized}`
            }]
          }],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 5
          }
        }),
        signal: AbortSignal.timeout(1800)
      }
    );

    if (!response.ok) return false;

    const result: any = await response.json();
    const verdict = String(
      result.candidates?.[0]?.content?.parts?.[0]?.text || ''
    ).trim().toUpperCase();

    return verdict === 'ALLOW';
  } catch {
    return false;
  }
}
