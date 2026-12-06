/**
 * PIP V4.1 Multi-Scenario Held-Out Evaluation & Ablation Study.
 *
 * Uses 8 independent held-out seeds [1001..1008] (completely disjoint from V4's [11..55])
 * across 3 realistic synthetic scenarios (2,000 cycles per scenario per policy).
 * Strictly offline simulation — completely separate from live user telemetry.
 */

import { performance } from 'node:perf_hooks'
import { build } from 'esbuild'

const { outputFiles } = await build({
  stdin: {
    contents: `
      export * from './src/pip/autonomy/decisionEngine';
      export * from './src/pip/autonomy/internalState';
      export * from './src/pip/ml/banditModel';
    `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: 'esm',
})

const {
  AUTONOMOUS_GOALS,
  GOAL_DEFINITIONS,
  PipAutonomousDecisionEngine,
  PipInternalStateController,
  PipBanditModel,
} = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const INTERVENTION_GOALS = new Set(['assist_user', 'teach_commands', 'social_interaction', 'play'])

const SCENARIOS = {
  mixed_everyday: { pType: 0.32, pRead: 0.25, pErr: 0.22, pRepeatErr: 0.25, startMastery: 0.20, endMastery: 0.85 },
  beginner_struggling: { pType: 0.20, pRead: 0.15, pErr: 0.42, pRepeatErr: 0.45, startMastery: 0.15, endMastery: 0.55 },
  deep_focus_coder: { pType: 0.50, pRead: 0.30, pErr: 0.08, pRepeatErr: 0.15, startMastery: 0.65, endMastery: 0.95 },
}

const POLICIES = {
  random: { kind: 'random' },
  rule_based: { kind: 'rule_based' },
  v41_full: { kind: 'engine', cfg: { useUtilityAI: true, useLinUCB: true, useCooldowns: true, useBKT: true } },
  ablate_no_linucb: { kind: 'engine', cfg: { useUtilityAI: true, useLinUCB: false, useCooldowns: true, useBKT: true } },
  ablate_no_cooldown: { kind: 'engine', cfg: { useUtilityAI: true, useLinUCB: true, useCooldowns: false, useBKT: true } },
  ablate_no_bkt: { kind: 'engine', cfg: { useUtilityAI: true, useLinUCB: true, useCooldowns: true, useBKT: false } },
  ablate_no_utility: { kind: 'engine', cfg: { useUtilityAI: false, useLinUCB: true, useCooldowns: true, useBKT: true } },
}

function runScenario(policyKey, scenarioKey, seed, rounds = 250) {
  const rng = mulberry32(seed)
  const sc = SCENARIOS[scenarioKey]
  const pol = POLICIES[policyKey]

  const internal = new PipInternalStateController()
  const bandit = new PipBanditModel(1_770_000_000_000)
  const engine = pol.kind === 'engine' ? new PipAutonomousDecisionEngine(pol.cfg) : null

  let interventions = 0
  let unnecessaryInterruptions = 0
  let assistOpportunities = 0
  let assistSuccesses = 0
  let suggestionsShown = 0
  let suggestionsAccepted = 0
  let collisionViolations = 0
  let repetitions = 0
  let cumulativeReward = 0
  let prevGoal = null
  let currentAnchor = 'top_right'

  const t0 = performance.now()
  for (let t = 1; t <= rounds; t++) {
    const nowMs = 1_770_000_000_000 + t * 12_000
    const isUserTyping = rng() < sc.pType
    const isUserReading = !isUserTyping && rng() < sc.pRead
    const hasErr = !isUserTyping && rng() < sc.pErr
    const recentErrorCount = hasErr ? (rng() < sc.pRepeatErr ? 2 : 1) : 0
    const idleSec = isUserTyping || isUserReading ? rng() * 3 : rng() * 65
    const bktOverallMastery = sc.startMastery + (t / rounds) * (sc.endMastery - sc.startMastery)

    const perception = {
      nowMs,
      pointerNearPip: rng() < 0.14,
      isUserTyping,
      isUserReading,
      idleSec,
      recentErrorCount,
      recentSuccessCount: rng() < 0.5 ? 1 : 0,
      roomOnline: false,
      onboardingComplete: true,
      isCompactViewport: false,
      currentAnchor,
      bktOverallMastery,
      activeLesson: false,
    }

    const s = internal.tick(12, { isSleeping: prevGoal === 'sleep', isMoving: prevGoal === 'explore_terminal', idleSec })

    let chosenGoal
    let targetAnchor = currentAnchor
    if (pol.kind === 'random') {
      chosenGoal = AUTONOMOUS_GOALS[Math.floor(rng() * AUTONOMOUS_GOALS.length)]
      if (isUserTyping && chosenGoal === 'play') collisionViolations += 1
    } else if (pol.kind === 'rule_based') {
      if (isUserTyping) chosenGoal = 'avoid_interruption'
      else if (recentErrorCount > 0) chosenGoal = 'assist_user'
      else if (idleSec > 45) chosenGoal = 'sleep'
      else if (bktOverallMastery < 0.5) chosenGoal = 'teach_commands'
      else chosenGoal = 'observe_user'
    } else {
      const snap = bandit.getSnapshot(nowMs, 'memory')
      const rec = engine.decide(perception, s, snap.armScores)
      chosenGoal = rec.chosenGoal
      targetAnchor = rec.plan.targetAnchor
    }

    if (prevGoal === chosenGoal) repetitions += 1
    prevGoal = chosenGoal
    currentAnchor = targetAnchor

    const isIntervening = INTERVENTION_GOALS.has(chosenGoal)
    if (isIntervening) interventions += 1
    if (isIntervening && (isUserTyping || (isUserReading && recentErrorCount === 0))) {
      unnecessaryInterruptions += 1
    }
    if (recentErrorCount > 0) {
      assistOpportunities += 1
      if (chosenGoal === 'assist_user' || chosenGoal === 'teach_commands') assistSuccesses += 1
    }

    // Ground-truth synthetic session reward
    let reward = 0.05
    if (isUserTyping || (isUserReading && recentErrorCount === 0)) {
      reward = chosenGoal === 'avoid_interruption' || chosenGoal === 'observe_user' ? 0.75 : -0.85
    } else if (recentErrorCount > 0) {
      reward = chosenGoal === 'assist_user' ? 0.90 : chosenGoal === 'teach_commands' ? 0.55 : -0.35
    } else if (idleSec > 45) {
      reward = chosenGoal === 'sleep' || chosenGoal === 'rest' ? 0.70 : -0.20
    } else {
      reward = chosenGoal === 'explore_terminal' || chosenGoal === 'play' || chosenGoal === 'social_interaction' ? 0.60 : 0.25
    }

    if (chosenGoal === 'assist_user' || chosenGoal === 'teach_commands') {
      suggestionsShown += 1
      if (reward > 0.2) suggestionsAccepted += 1
    }

    cumulativeReward += reward
    if (pol.kind === 'engine' && pol.cfg.useLinUCB) {
      bandit.recordFeedback(reward, reward >= 0 ? 'explicit_positive' : 'explicit_negative', GOAL_DEFINITIONS[chosenGoal].linkedArm, nowMs)
    }
  }

  const totalMs = performance.now() - t0
  return {
    interventionFrequency: interventions / rounds,
    unnecessaryInterruptions,
    taskAssistanceSuccess: assistOpportunities > 0 ? assistSuccesses / assistOpportunities : 1,
    suggestionAcceptance: suggestionsShown > 0 ? suggestionsAccepted / suggestionsShown : 1,
    collisionViolations,
    repetitionRate: repetitions / rounds,
    cumulativeReward,
    avgCpuMs: totalMs / rounds,
  }
}

const HELD_OUT_SEEDS = [1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008]
const report = {}

for (const scKey of Object.keys(SCENARIOS)) {
  report[scKey] = {}
  for (const polKey of Object.keys(POLICIES)) {
    const runs = HELD_OUT_SEEDS.map(s => runScenario(polKey, scKey, s, 250))
    const avg = fn => Number((runs.reduce((a, r) => a + fn(r), 0) / runs.length).toFixed(4))
    report[scKey][polKey] = {
      interventionFrequency: avg(r => r.interventionFrequency),
      unnecessaryInterruptions: avg(r => r.unnecessaryInterruptions),
      taskAssistanceSuccess: avg(r => r.taskAssistanceSuccess),
      suggestionAcceptance: avg(r => r.suggestionAcceptance),
      collisionViolations: avg(r => r.collisionViolations),
      repetitionRate: avg(r => r.repetitionRate),
      cumulativeReward: avg(r => r.cumulativeReward),
      avgCpuMs: avg(r => r.avgCpuMs),
    }
  }
}

console.log('=== PIP V4.1 HELD-OUT MULTI-SCENARIO EVALUATION & ABLATION STUDY (8 seeds x 250 rounds = 2,000 cycles/scenario/policy) ===')
console.log(JSON.stringify(report, null, 2))
