// Tactical configuration: base numbers, style presets, team settings, player roles,
// inheritance, validation and compilation. Pure data and functions: no kernel, no rendering.
//
// Inheritance order (later layers override earlier ones):
//   base tactic -> style preset -> team settings -> player roles -> individual overrides -> in-match changes
// The compiler only turns named levels into numbers; it never reads natural language and never runs model output as code.

export const TACTIC_VERSION = 1;

export const POSITIONS = Object.freeze(['GK', 'RB', 'CB', 'LB', 'DM', 'CM', 'AM', 'RW', 'LW', 'ST']);

// Every number the AI decision code reads. The values are the current kernel behaviour, moved here unchanged.
export const BASE_AI = Object.freeze({
  // off-ball positioning
  attackPush: 10,            // metres an attacking team pushes its block forward
  attackLead: 7,             // metres ahead of the ball an attacker wants to receive
  positioningLead: 0.08,     // extra lead per point of the positioning rating
  attackAnchorMin: -47,
  attackAnchorMax: 47,
  ballXInfluence: 0.36,      // how strongly the block follows the ball along the pitch
  ballXClampMin: -19,
  ballXClampMax: 19,
  ballZInfluence: 0.23,
  ballZClampMin: -9,
  ballZClampMax: 9,
  widthScale: 1,             // multiplier on home lateral positions
  defensiveLineShift: 0,     // metres the block moves along the attack direction without the ball
  supportLine: 0,            // a player only joins the attacking anchor when homeX*dir >= supportLine
  // passing choice (aiPass)
  passMinDistance: 5,
  passMaxDistance: 52,
  passMinProgress: -12,
  spaceInit: 12,
  laneInit: 12,
  laneTMin: 0.08,
  laneTMax: 0.95,
  progressClampMin: -12,
  progressClampMax: 25,
  progressWeight: 0.65,
  spaceClampMin: 0,
  spaceClampMax: 10,
  spaceWeight: 2.4,
  laneClampMin: 0,
  laneClampMax: 6,
  laneWeight: 1.5,
  distanceWeight: 0.12,
  blockedLane: 1.8,
  blockedPenalty: 14,
  lobTargetBonus: 0,         // extra score for a candidate as a high-ball target
  // ball carrier
  cutInsideX: 24,
  cutInsideZ: 10,
  cutInsideTargetX: 44,
  carryTargetX: 49,
  cutInsideZFactor: 0.1,
  carryZFactor: 0.7,
  pressureRadius: 4,
  passRate: 0.6,             // chance per second of playing the ball without pressure
  lobLane: 1.8,
  lobSpace: 4,
  throughAhead: 8,
  throughSpace: 5,
  throughChance: 0.25,
  escapeZ: 6,
  escapeClamp: 29,
  // shooting
  shotClose: 13,
  shotPressureDistance: 20,
  shotPressureZ: 12,
  longShotChance: 0.12,
  longShotDistance: 24,
  longShotZ: 6,
  shotPowerMin: 0.4,
  shotPowerRange: 0.45,
  awayCornerChance: 0.82,
  // pressing
  chasers: 1,
  extraPressMinProgress: Infinity, // extra chasers only engage when the ball is at least this far upfield
  pressTime: Infinity,             // seconds a team keeps chasing after losing the ball
  secondBall: 0,             // 1 = this player also chases loose balls near the opponent box
  // tempo
  thinkScale: 1,             // multiplier on every decision delay
  // goalkeeper distribution
  keeperPassLane: 1.8,
  keeperPassDistance: 36,
});

// The default tactic is exactly the kernel behaviour recorded in football-baseline.json.
export const BASE_TACTIC = Object.freeze({
  id: 'default',
  name: '默认战术',
  formation: null,
  style: 'balanced',
  team: Object.freeze({ mentality: 'balanced', passing: 'mixed', tempo: 'normal', width: 'normal', defensiveLine: 'normal', pressing: 'balanced' }),
  roles: Object.freeze({}),
  players: Object.freeze({}),
  changes: Object.freeze([]),
  ai: BASE_AI,
});

// Team settings: named levels compiled into numbers. The level used by BASE_TACTIC reproduces current behaviour.
export const TEAM_SETTINGS = Object.freeze({
  mentality: {
    label: '心态',
    levels: {
      defensive: { attackPush: 4, attackLead: 5, supportLine: 8 },
      balanced: { attackPush: 10, attackLead: 7, supportLine: 0 },
      attacking: { attackPush: 14, attackLead: 9, supportLine: -4 },
      veryAttacking: { attackPush: 18, attackLead: 11, supportLine: -12 },
    },
  },
  passing: {
    label: '传球',
    levels: {
      short: { progressWeight: 0.45, spaceWeight: 2.8, distanceWeight: 0.22, passMaxDistance: 38, throughChance: 0.15 },
      mixed: { progressWeight: 0.65, spaceWeight: 2.4, distanceWeight: 0.12, passMaxDistance: 52, throughChance: 0.25 },
      direct: { progressWeight: 0.95, spaceWeight: 2.0, distanceWeight: 0.08, passMaxDistance: 60, throughChance: 0.4 },
    },
  },
  tempo: {
    label: '节奏',
    levels: {
      slow: { passRate: 0.3, thinkScale: 1.35 },
      normal: { passRate: 0.6, thinkScale: 1 },
      fast: { passRate: 0.95, thinkScale: 0.8 },
      veryFast: { passRate: 1.4, thinkScale: 0.65 },
    },
  },
  width: {
    label: '宽度',
    levels: {
      narrow: { widthScale: 0.82, carryZFactor: 0.55 },
      normal: { widthScale: 1, carryZFactor: 0.7 },
      wide: { widthScale: 1.18, carryZFactor: 0.85 },
    },
  },
  defensiveLine: {
    label: '防线',
    levels: {
      low: { defensiveLineShift: -6 },
      normal: { defensiveLineShift: 0 },
      high: { defensiveLineShift: 5 },
      higher: { defensiveLineShift: 9 },
    },
  },
  pressing: {
    label: '压迫',
    levels: {
      low: { chasers: 1, extraPressMinProgress: Infinity, pressTime: 3 },
      balanced: { chasers: 1, extraPressMinProgress: Infinity, pressTime: Infinity },
      theirHalf: { chasers: 2, extraPressMinProgress: 0, pressTime: 8 },
      high: { chasers: 3, extraPressMinProgress: -Infinity, pressTime: Infinity },
    },
  },
});

// Style presets sit between the base tactic and team settings; team settings still win.
export const STYLES = Object.freeze({
  balanced: { label: '均衡', team: {} },
  high_press: { label: '高位逼抢', team: { pressing: 'theirHalf', defensiveLine: 'high', tempo: 'fast' } },
  possession: { label: '控球', team: { passing: 'short', tempo: 'slow', width: 'wide' } },
  counter: { label: '防守反击', team: { mentality: 'defensive', passing: 'direct', tempo: 'fast', pressing: 'low', defensiveLine: 'low' } },
  direct: { label: '直接', team: { passing: 'direct', tempo: 'fast' } },
});

// Player roles: per-position overrides on top of the team numbers.
export const ROLES = Object.freeze({
  inside_forward: {
    label: '内切边锋',
    ai: { cutInsideX: 16, cutInsideZ: 8, cutInsideZFactor: 0.05, longShotChance: 0.2, shotPressureDistance: 22 },
  },
  target_man: {
    label: '支点中锋',
    ai: { carryZFactor: 0.45, cutInsideZ: 30, ballXInfluence: 0.2, lobTargetBonus: 6 },
  },
  anchor: {
    label: '拖后组织者',
    ai: { supportLine: 10, throughChance: 0.05, blockedLane: 2.6, passRate: 0.4 },
  },
  shadow_striker: {
    label: '影子前锋',
    ai: { supportLine: -20, attackLead: 11, secondBall: 1, shotClose: 15 },
  },
});

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function checkKeys(obj, allowed, path, errors) {
  if (!isPlainObject(obj)) { errors.push(`${path} 必须是对象`); return false; }
  let ok = true;
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(key)) { errors.push(`${path} 含非法键 ${key}`); ok = false; continue; }
    if (!allowed.includes(key)) { errors.push(`${path} 含未知键 ${key}`); ok = false; }
  }
  return ok;
}

// Accepted aliases for named levels. An alias compiles to exactly the numbers of its canonical level.
export const LEVEL_ALIASES = Object.freeze({
  passing: { moreDirect: 'direct' },
  mentality: { attack: 'attacking', defend: 'defensive' },
});
export const resolveLevel = (key, level) => (LEVEL_ALIASES[key] && Object.hasOwn(LEVEL_ALIASES[key], level) ? LEVEL_ALIASES[key][level] : level);
const normalizeTeam = (team) => Object.fromEntries(Object.entries(team).map(([key, level]) => [key, resolveLevel(key, level)]));

function checkTeamSettings(team, path, errors) {
  if (team === undefined) return;
  if (!checkKeys(team, Object.keys(TEAM_SETTINGS), path, errors)) return;
  for (const [key, level] of Object.entries(team)) {
    const canonical = resolveLevel(key, level);
    if (!Object.hasOwn(TEAM_SETTINGS[key].levels, canonical)) {
      const aliases = Object.keys(LEVEL_ALIASES[key] ?? {});
      errors.push(`${path}.${key} 的取值 ${JSON.stringify(level)} 不在可选档位 ${Object.keys(TEAM_SETTINGS[key].levels).join('/')}${aliases.length ? `（别名：${aliases.join('/')}）` : ''} 内`);
    }
  }
}

function checkRoles(roles, path, errors) {
  if (roles === undefined) return;
  if (!checkKeys(roles, POSITIONS, path, errors)) return;
  for (const [position, role] of Object.entries(roles)) {
    if (!Object.hasOwn(ROLES, role)) errors.push(`${path}.${position} 的角色 ${JSON.stringify(role)} 不在可选角色 ${Object.keys(ROLES).join('/')} 内`);
  }
}

function checkAiOverrides(overrides, path, errors) {
  if (overrides === undefined) return;
  if (!checkKeys(overrides, Object.keys(BASE_AI), path, errors)) return;
  for (const [key, value] of Object.entries(overrides)) {
    if (typeof value !== 'number' || !Number.isFinite(value) && value !== Infinity && value !== -Infinity) errors.push(`${path}.${key} 必须是有限数值`);
  }
}

function checkChanges(changes, errors) {
  if (changes === undefined) return;
  if (!Array.isArray(changes)) { errors.push('changes 必须是数组'); return; }
  changes.forEach((change, i) => {
    const path = `changes[${i}]`;
    if (!checkKeys(change, ['when', 'team', 'roles', 'players', 'note'], path, errors)) return;
    if (!isPlainObject(change.when)) { errors.push(`${path}.when 必须是对象`); return; }
    if (!checkKeys(change.when, ['fromMinute', 'toMinute', 'score'], `${path}.when`, errors)) return;
    if (change.when.fromMinute !== undefined && !(Number.isFinite(change.when.fromMinute) && change.when.fromMinute >= 0 && change.when.fromMinute <= 90)) errors.push(`${path}.when.fromMinute 必须在 0–90 之间`);
    if (change.when.toMinute !== undefined && !(Number.isFinite(change.when.toMinute) && change.when.toMinute >= 0 && change.when.toMinute <= 90)) errors.push(`${path}.when.toMinute 必须在 0–90 之间`);
    if (change.when.score !== undefined && !['level', 'leading', 'losing', 'drawing'].includes(change.when.score)) errors.push(`${path}.when.score 只能是 level/leading/losing/drawing`);
    if (change.note !== undefined && typeof change.note !== 'string') errors.push(`${path}.note 必须是字符串`);
    checkTeamSettings(change.team, `${path}.team`, errors);
    checkRoles(change.roles, `${path}.roles`, errors);
    if (change.players !== undefined) {
      if (!isPlainObject(change.players)) { errors.push(`${path}.players 必须是对象`); return; }
      for (const [number, overrides] of Object.entries(change.players)) {
        if (!/^\d{1,3}$/.test(number)) { errors.push(`${path}.players 的键必须是球衣号码`); continue; }
        checkAiOverrides(overrides, `${path}.players.${number}`, errors);
      }
    }
  });
}

// Validates a tactic document against the schema. Returns { ok, errors, value } and never throws on bad input.
export function validateTactic(input) {
  const errors = [];
  if (!isPlainObject(input)) return { ok: false, errors: ['战术必须是 JSON 对象'], value: null };
  if (!checkKeys(input, ['id', 'name', 'formation', 'style', 'team', 'roles', 'players', 'changes', 'note', 'ai'], 'tactic', errors)) return { ok: false, errors, value: null };
  if (typeof input.id !== 'string' || !/^[a-z0-9][a-z0-9-_]{1,40}$/.test(input.id)) errors.push('id 必须是小写字母、数字、连字符组成的 2–41 位字符串');
  if (typeof input.name !== 'string' || !input.name.trim()) errors.push('name 必须是非空字符串');
  if (input.formation !== undefined && input.formation !== null && typeof input.formation !== 'string') errors.push('formation 必须是字符串或 null');
  if (input.style !== undefined && !Object.hasOwn(STYLES, input.style)) errors.push(`style 只能是 ${Object.keys(STYLES).join('/')}`);
  if (input.note !== undefined && typeof input.note !== 'string') errors.push('note 必须是字符串');
  // `ai` may only appear as the documentation copy of the base numbers; real values come from the layers below.
  if (input.ai !== undefined) {
    if (!isPlainObject(input.ai)) errors.push('ai 必须是对象');
    else for (const [key, value] of Object.entries(input.ai)) {
      if (!Object.hasOwn(BASE_AI, key) || !Object.is(input.ai[key], BASE_AI[key])) errors.push(`ai.${key} 不等于基础数值，战术只能通过设置、角色和覆盖修改`);
    }
  }
  checkTeamSettings(input.team, 'team', errors);
  checkRoles(input.roles, 'roles', errors);
  if (input.players !== undefined) {
    if (!isPlainObject(input.players)) errors.push('players 必须是对象');
    else for (const [number, overrides] of Object.entries(input.players)) {
      if (FORBIDDEN_KEYS.has(number) || !/^\d{1,3}$/.test(number)) { errors.push(`players 的键必须是球衣号码，收到 ${number}`); continue; }
      checkAiOverrides(overrides, `players.${number}`, errors);
    }
  }
  checkChanges(input.changes, errors);
  if (errors.length) return { ok: false, errors, value: null };
  const value = {
    id: input.id,
    name: input.name.trim(),
    formation: input.formation ?? null,
    style: input.style ?? 'balanced',
    // Only what the author wrote. Filling in defaults here would silently override the style preset.
    team: normalizeTeam(input.team ?? {}),
    roles: { ...(input.roles ?? {}) },
    players: { ...(input.players ?? {}) },
    changes: (input.changes ?? []).map(c => ({ when: { ...c.when }, team: normalizeTeam(c.team ?? {}), roles: c.roles ?? {}, players: c.players ?? {}, note: c.note ?? '' })),
    note: input.note ?? '',
  };
  return { ok: true, errors: [], value };
}

// Team levels a style stands for before the author's own settings are applied.
const styleTeam = (style) => ({ ...BASE_TACTIC.team, ...STYLES[style].team });

const teamNumbers = (settings) => {
  const numbers = {};
  for (const [key, level] of Object.entries(settings)) Object.assign(numbers, TEAM_SETTINGS[key].levels[level]);
  return numbers;
};

const changeMatches = (change, { minute, goalDifference }) => {
  const when = change.when;
  if (when.fromMinute !== undefined && minute < when.fromMinute) return false;
  if (when.toMinute !== undefined && minute > when.toMinute) return false;
  if (when.score === 'leading' && goalDifference <= 0) return false;
  if (when.score === 'losing' && goalDifference >= 0) return false;
  if (when.score === 'drawing' && goalDifference !== 0) return false;
  if (when.score === 'level' && goalDifference !== 0) return false;
  return true;
};

// Layers one tactic document for one team. `lineup` supplies positions and shirt numbers for roles and overrides.
export function compileTactic(input, lineup = null) {
  const { ok, errors, value } = validateTactic(input);
  if (!ok) { const error = new Error('战术校验失败：' + errors.join('；')); error.errors = errors; throw error; }
  const cards = lineup?.players ?? [];
  const baseTeam = { ...styleTeam(value.style), ...value.team };
  const build = (teamSettings, roles, players, changes) => {
    const teamAI = { ...BASE_AI, ...teamNumbers(teamSettings) };
    const playerAI = cards.map((card, index) => {
      const role = roles[card.position];
      const roleAI = role ? ROLES[role].ai : null;
      const override = players[String(card.number)];
      const ai = { ...teamAI };
      if (roleAI) Object.assign(ai, roleAI);
      if (override) Object.assign(ai, override);
      return ai;
    });    return { teamAI, playerAI };
  };
  const initial = build(baseTeam, value.roles, value.players, []);
  return {
    version: TACTIC_VERSION,
    id: value.id,
    name: value.name,
    formation: value.formation,
    style: value.style,
    source: value,
    team: baseTeam,
    roles: value.roles,
    changes: value.changes,
    teamAI: initial.teamAI,
    playerAI: initial.playerAI,
    // In-match changes are re-evaluated only when the minute or the score state changes.
    resolve({ minute = 0, goalDifference = 0 } = {}) {
      let teamSettings = baseTeam, roles = value.roles, players = value.players;
      const active = [];
      for (const [index, change] of value.changes.entries()) {
        if (!changeMatches(change, { minute, goalDifference })) continue;
        active.push(index);
        teamSettings = { ...teamSettings, ...change.team };
        roles = { ...roles, ...change.roles };
        players = { ...players, ...change.players };
      }
      return { ...build(teamSettings, roles, players, []), active };
    },
  };
}

export const DEFAULT_TACTIC = BASE_TACTIC;

// Human-readable summary of what a tactic changes against the default, for the lab and the AI assistant.
export function describeTactic(input) {
  const { ok, errors, value } = validateTactic(input);
  if (!ok) return { ok: false, errors };
  const parts = [];
  if (value.style !== 'balanced') parts.push(`风格：${STYLES[value.style].label}`);
  for (const [key, level] of Object.entries(value.team)) {
    if (styleTeam(value.style)[key] !== level) parts.push(`${TEAM_SETTINGS[key].label}：${level}`);
  }
  for (const [position, role] of Object.entries(value.roles)) parts.push(`${position}：${ROLES[role].label}`);
  for (const [number, overrides] of Object.entries(value.players)) parts.push(`#${number} 覆盖 ${Object.keys(overrides).join('/')}`);
  for (const change of value.changes) {
    const when = [change.when.fromMinute !== undefined ? `${change.when.fromMinute} 分钟起` : '', change.when.score ? `比分 ${change.when.score}` : ''].filter(Boolean).join('、');
    parts.push(`临场（${when || '始终'}）：${Object.entries(change.team).map(([k, v]) => `${TEAM_SETTINGS[k].label}→${v}`).join('，')}`);
  }
  return { ok: true, summary: parts.length ? parts.join('；') : '与默认战术相同', value };
}
