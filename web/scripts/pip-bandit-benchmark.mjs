/**
 * Offline Simulation Benchmark for PIP Contextual Bandit Policies.
 *
 * IMPORTANT: This script evaluates policies on SYNTHETIC user personas with a
 * known ground-truth oracle reward model. It is strictly separated from live
 * user telemetry and never mutates live IndexedDB/localStorage state.
 *
 * Compares:
 *   1. Random Policy
 *   2. Rule-based Policy (hand-crafted if/else heuristics)
 *   3. Disjoint LinUCB Policy (actual PipBanditModel)
 */

import { build } from 'esbuild'

const { outputFiles } = await build({
  stdin: {
    contents: `
      export * from './src/pip/types';
      export * from './src/pip/ml/banditModel';
      export * from './src/pip/ml/linearAlgebra';
    `,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: 'esm',
})

const { PIP_ACTION_ARMS, PipBanditModel, dot } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)

// Deterministic PRNG (Mulberry32) for reproducible experiments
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

function gaussianNoise(rng, std = 0.08) {
  const u1 = Math.max(1e-7, rng())
  const u2 = rng()
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2) * std
}

/**
 * Ground-truth linear reward weights per synthetic persona:
 * Features: [interactionRate, sessionDuration, idleRatio, cmdExploration, cmdNavigation, cmdPip, acceptanceRate, timeOfDay]
 */
const PERSONAS = {
  focused_developer: {
    label: 'Focused Developer (prefers quiet during high activity)',
    weights: {
      quiet_observe:  [ 0.90,  0.30, -0.20,  0.00,  0.20, -0.10,  0.00,  0.10],
      curious_react:  [-0.35, -0.10,  0.30,  0.35,  0.00,  0.30,  0.10,  0.05],
      playful_cheer:  [-0.75, -0.25,  0.15,  0.05, -0.20,  0.55,  0.05,  0.10],
      assist_suggest: [-0.65,  0.10,  0.50,  0.55,  0.25,  0.10,  0.40,  0.05],
      scan_focus:     [ 0.25,  0.25, -0.15,  0.15,  0.55,  0.15,  0.05,  0.05],
      rest_nap:       [-0.45,  0.15,  0.75, -0.10, -0.10, -0.15,  0.00, -0.35],
    },
  },
  curious_explorer: {
    label: 'Curious Explorer (likes suggestions & playful reactions)',
    weights: {
      quiet_observe:  [-0.15, -0.10, -0.10, -0.20, -0.10, -0.20, -0.10,  0.00],
      curious_react:  [ 0.35,  0.15,  0.10,  0.65,  0.20,  0.40,  0.25,  0.15],
      playful_cheer:  [ 0.40,  0.10,  0.05,  0.30,  0.10,  0.80,  0.35,  0.25],
      assist_suggest: [ 0.25,  0.20,  0.25,  0.85,  0.45,  0.30,  0.65,  0.15],
      scan_focus:     [ 0.10,  0.20,  0.00,  0.25,  0.45,  0.20,  0.10,  0.05],
      rest_nap:       [-0.50,  0.05,  0.55, -0.30, -0.20, -0.25, -0.15, -0.30],
    },
  },
  night_owl: {
    label: 'Night Owl (prefers calm/sleep at night, scan when navigating)',
    weights: {
      quiet_observe:  [ 0.35,  0.25,  0.15,  0.05,  0.10,  0.00,  0.05, -0.20],
      curious_react:  [ 0.05,  0.00,  0.10,  0.35,  0.10,  0.25,  0.10,  0.30],
      playful_cheer:  [-0.35, -0.20, -0.20,  0.00, -0.10,  0.35,  0.05,  0.55],
      assist_suggest: [-0.20,  0.10,  0.30,  0.55,  0.25,  0.10,  0.35,  0.25],
      scan_focus:     [ 0.30,  0.30, -0.10,  0.15,  0.80,  0.15,  0.05,  0.00],
      rest_nap:       [-0.30,  0.35,  0.80, -0.10, -0.15, -0.10,  0.00, -0.65],
    },
  },
}

function clampReward(v) {
  return Math.max(-1, Math.min(1, v))
}

function sampleContext(rng, personaKey) {
  // Generate realistic 8D context vectors in [0, 1]^8
  const interactionRate = rng()
  const sessionDuration = rng()
  const idleRatio = interactionRate > 0.65 ? rng() * 0.25 : rng()
  const c1 = rng()
  const c2 = rng()
  const c3 = rng()
  const sum = c1 + c2 + c3 + 0.2
  const cmdExploration = c1 / sum
  const cmdNavigation = c2 / sum
  const cmdPip = c3 / sum
  const acceptanceRate = 0.2 + rng() * 0.6
  const timeOfDay = personaKey === 'night_owl' ? rng() * 0.35 : rng()
  return [
    interactionRate,
    sessionDuration,
    idleRatio,
    cmdExploration,
    cmdNavigation,
    cmdPip,
    acceptanceRate,
    timeOfDay,
  ]
}

function trueExpectedReward(persona, arm, x) {
  return clampReward(dot(persona.weights[arm], x))
}

function ruleBasedSelect(x) {
  const [interactionRate, , idleRatio, cmdExploration, cmdNavigation, cmdPip, acceptanceRate, timeOfDay] = x
  if (idleRatio > 0.65 || timeOfDay < 0.15) return 'rest_nap'
  if (interactionRate > 0.6) return 'quiet_observe'
  if (cmdNavigation > 0.45) return 'scan_focus'
  if (cmdExploration > 0.35 && acceptanceRate > 0.45) return 'assist_suggest'
  if (cmdPip > 0.35) return 'playful_cheer'
  return 'curious_react'
}

function runPolicyOnPersona(policyName, personaKey, rounds, seed) {
  const rng = mulberry32(seed)
  const persona = PERSONAS[personaKey]
  const linucb = new PipBanditModel(1_760_000_000_000)

  let cumulativeReward = 0
  let cumulativeRegret = 0
  let suggestionsShown = 0
  let suggestionsAccepted = 0
  const checkpoints = {}
  const checkSteps = new Set([25, 50, 100, 150, 200, 250, 300])

  for (let t = 1; t <= rounds; t++) {
    const x = sampleContext(rng, personaKey)

    // Oracle best arm & expected reward
    let oracleReward = -Infinity
    for (const arm of PIP_ACTION_ARMS) {
      const mu = trueExpectedReward(persona, arm, x)
      if (mu > oracleReward) oracleReward = mu
    }

    let chosenArm
    if (policyName === 'random') {
      chosenArm = PIP_ACTION_ARMS[Math.floor(rng() * PIP_ACTION_ARMS.length)]
    } else if (policyName === 'rule_based') {
      chosenArm = ruleBasedSelect(x)
    } else {
      // Disjoint LinUCB using actual PipBanditModel.scoreArms(x)
      const scores = linucb.scoreArms(x)
      let best = scores[0]
      for (let i = 1; i < scores.length; i++) {
        if (scores[i].ucbScore > best.ucbScore + 1e-9) best = scores[i]
      }
      chosenArm = best.arm
    }

    const expectedR = trueExpectedReward(persona, chosenArm, x)
    const observedR = clampReward(expectedR + gaussianNoise(rng, 0.08))
    const stepRegret = Math.max(0, oracleReward - expectedR)

    cumulativeReward += observedR
    cumulativeRegret += stepRegret

    if (chosenArm === 'assist_suggest') {
      suggestionsShown += 1
      if (observedR > 0.15) suggestionsAccepted += 1
    }

    if (policyName === 'linucb') {
      // Feed observed reward with exact context vector x to LinUCB matrices
      linucb.computeContextVector = () => x
      linucb.recordFeedback(observedR, observedR >= 0 ? 'explicit_positive' : 'explicit_negative', chosenArm, 1_760_000_000_000 + t * 1000)
    }

    if (checkSteps.has(t)) {
      checkpoints[t] = {
        meanReward: cumulativeReward / t,
        avgRegret: cumulativeRegret / t,
        cumRegret: cumulativeRegret,
      }
    }
  }

  return {
    cumulativeReward,
    cumulativeRegret,
    meanReward: cumulativeReward / rounds,
    avgRegret: cumulativeRegret / rounds,
    suggestionsShown,
    suggestionsAccepted,
    acceptanceRate: suggestionsShown > 0 ? suggestionsAccepted / suggestionsShown : null,
    checkpoints,
  }
}

const ROUNDS = 300
const SEEDS = [101, 202, 303, 404, 505]
const POLICIES = ['random', 'rule_based', 'linucb']

const summary = {}
for (const personaKey of Object.keys(PERSONAS)) {
  summary[personaKey] = {}
  for (const policy of POLICIES) {
    const runs = SEEDS.map(seed => runPolicyOnPersona(policy, personaKey, ROUNDS, seed))
    const avg = fn => runs.reduce((s, r) => s + fn(r), 0) / runs.length
    const validAccept = runs.filter(r => r.acceptanceRate !== null)
    const checkpoints = {}
    for (const step of [25, 50, 100, 150, 200, 250, 300]) {
      checkpoints[step] = {
        meanReward: Number(avg(r => r.checkpoints[step].meanReward).toFixed(4)),
        avgRegret: Number(avg(r => r.checkpoints[step].avgRegret).toFixed(4)),
      }
    }
    summary[personaKey][policy] = {
      cumulativeReward: Number(avg(r => r.cumulativeReward).toFixed(2)),
      meanReward: Number(avg(r => r.meanReward).toFixed(4)),
      cumulativeRegret: Number(avg(r => r.cumulativeRegret).toFixed(2)),
      avgRegret: Number(avg(r => r.avgRegret).toFixed(4)),
      acceptanceRate:
        validAccept.length > 0
          ? Number((validAccept.reduce((s, r) => s + r.acceptanceRate, 0) / validAccept.length).toFixed(4))
          : null,
      checkpoints,
    }
  }
}

console.log('=== OFFLINE SIMULATED BENCHMARK (SYNTHETIC PERSONAS · NOT LIVE USER DATA) ===')
console.log(`Rounds per run: ${ROUNDS} · Seeds: ${SEEDS.length} (${ROUNDS * SEEDS.length} rounds/persona/policy)\n`)
console.log(JSON.stringify(summary, null, 2))
