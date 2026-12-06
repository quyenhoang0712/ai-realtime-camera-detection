/**
 * PIP V4 Offline Autonomy Evaluation Benchmark.
 *
 * IMPORTANT: Strictly an OFFLINE SIMULATION on synthetic user sessions.
 * Completely separated from real user telemetry in browser IndexedDB.
 *
 * Compares 3 behavior selection policies:
 *   1. Random Policy
 *   2. Rule-based Policy
 *   3. Adaptive ML Policy (Utility AI + Disjoint LinUCB)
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

function evaluateSession(policyName, seed, rounds = 250) {
  const rng = mulberry32(seed)
  const internal = new PipInternalStateController()
  const bandit = new PipBanditModel(1_765_000_000_000)
  const decisionEngine = new PipAutonomousDecisionEngine()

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

  const tStart = performance.now()

  for (let t = 1; t <= rounds; t++) {
    const nowMs = 1_765_000_000_000 + t * 12_000
    const isUserTyping = rng() < 0.32
    const isUserReading = !isUserTyping && rng() < 0.25
    const recentErrorCount = !isUserTyping && rng() < 0.22 ? 1 : 0
    const idleSec = isUserTyping || isUserReading ? rng() * 3 : rng() * 65
    const bktOverallMastery = Math.min(0.95, 0.2 + (t / rounds) * 0.65)

    const perception = {
      nowMs,
      pointerNearPip: rng() < 0.15,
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
    if (policyName === 'random') {
      chosenGoal = AUTONOMOUS_GOALS[Math.floor(rng() * AUTONOMOUS_GOALS.length)]
      // Random policy ignores no-go invariant occasionally if trying to jump during typing
      if (isUserTyping && chosenGoal === 'play') collisionViolations += 1
    } else if (policyName === 'rule_based') {
      if (isUserTyping) chosenGoal = 'avoid_interruption'
      else if (recentErrorCount > 0) chosenGoal = 'assist_user'
      else if (idleSec > 45) chosenGoal = 'sleep'
      else if (bktOverallMastery < 0.5) chosenGoal = 'teach_commands'
      else chosenGoal = 'observe_user'
    } else {
      const snap = bandit.getSnapshot(nowMs, 'memory')
      const rec = decisionEngine.decide(perception, s, snap.armScores)
      chosenGoal = rec.chosenGoal
      targetAnchor = rec.plan.targetAnchor
    }

    if (prevGoal === chosenGoal) repetitions += 1
    prevGoal = chosenGoal
    currentAnchor = targetAnchor

    const isIntervening = INTERVENTION_GOALS.has(chosenGoal)
    if (isIntervening) interventions += 1
    if (isIntervening && (isUserTyping || isUserReading)) unnecessaryInterruptions += 1
    if (recentErrorCount > 0) {
      assistOpportunities += 1
      if (chosenGoal === 'assist_user' || chosenGoal === 'teach_commands') assistSuccesses += 1
    }

    // Synthetic user preference model for reward calculation
    let reward = 0.05
    if (isUserTyping || isUserReading) {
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
    if (policyName === 'adaptive_ml') {
      const arm = GOAL_DEFINITIONS[chosenGoal].linkedArm
      bandit.recordFeedback(reward, reward >= 0 ? 'explicit_positive' : 'explicit_negative', arm, nowMs)
    }
  }

  const totalMs = performance.now() - tStart
  return {
    interventionRate: interventions / rounds,
    unnecessaryInterruptions,
    taskAssistSuccess: assistOpportunities > 0 ? assistSuccesses / assistOpportunities : 0,
    suggestionAcceptance: suggestionsShown > 0 ? suggestionsAccepted / suggestionsShown : 0,
    collisionViolations,
    repetitionRate: repetitions / rounds,
    cumulativeReward,
    avgDecisionMs: totalMs / rounds,
    frameBudgetPct: ((totalMs / rounds) / 16.67) * 100,
  }
}

const SEEDS = [11, 22, 33, 44, 55]
const POLICIES = ['random', 'rule_based', 'adaptive_ml']
const out = {}

for (const pol of POLICIES) {
  const runs = SEEDS.map(s => evaluateSession(pol, s, 250))
  const avg = fn => Number((runs.reduce((a, r) => a + fn(r), 0) / runs.length).toFixed(4))
  out[pol] = {
    interventionFrequency: avg(r => r.interventionRate),
    unnecessaryInterruptionsPer250: avg(r => r.unnecessaryInterruptions),
    taskAssistanceSuccess: avg(r => r.taskAssistSuccess),
    suggestionAcceptance: avg(r => r.suggestionAcceptance),
    collisionViolations: avg(r => r.collisionViolations),
    behaviorRepetitionRate: avg(r => r.repetitionRate),
    cumulativeReward: avg(r => r.cumulativeReward),
    avgDecisionCpuMs: avg(r => r.avgDecisionMs),
    frameBudgetPct: avg(r => r.frameBudgetPct),
  }
}

console.log('=== PIP V4 OFFLINE SIMULATION BENCHMARK (250 rounds x 5 seeds = 1,250 cycles/policy · NOT LIVE USER DATA) ===')
console.log(JSON.stringify(out, null, 2))
