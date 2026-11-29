import * as T from 'three'
import { Model } from './geometry'

/**
 * Shared Porsche 911 GT3 RS matte scale model.
 * Used both as the miniature on the right-wall display shelf and inside
 * the interactive 3D Vehicle Vision Inspector workspace.
 */
export function buildPorscheGT3RS(scale = 1): T.Group {
  const m = new Model()

  // Lower chassis / rocker panels & front splitter
  m.box([0, 0.056, 0], [0.27, 0.044, 0.62], '#d6cdbf', 0.012, [0, 0, 0], 'metal')
  m.box([0, 0.036, 0.305], [0.285, 0.014, 0.06], '#29221d', 0.005, [0, 0, 0], 'clay')
  m.box([0, 0.038, -0.305], [0.272, 0.018, 0.045], '#29221d', 0.005, [0, 0, 0], 'clay')

  // Wide rear & front fenders (GT3 RS haunches)
  m.box([0, 0.092, 0.01], [0.278, 0.064, 0.59], '#e7dfd1', 0.022, [0, 0, 0], 'metal')
  m.box([0, 0.088, 0.21], [0.276, 0.046, 0.19], '#e7dfd1', 0.019, [-0.12, 0, 0], 'metal')
  m.box([0, 0.104, -0.20], [0.292, 0.056, 0.19], '#e7dfd1', 0.022, [0.04, 0, 0], 'metal')

  // Front hood crease & subtle vent louvers
  m.box([0, 0.111, 0.19], [0.16, 0.01, 0.14], '#ded5c6', 0.004, [-0.14, 0, 0], 'clay')
  for (const sx of [-0.048, 0.048]) {
    m.box([sx, 0.112, 0.175], [0.04, 0.008, 0.055], '#352c26', 0.002, [-0.14, 0, 0], 'clay')
  }

  // Signature 911 fastback cabin & dark tinted glasshouse
  m.box([0, 0.144, -0.025], [0.205, 0.068, 0.29], '#251f1b', 0.024, [0, 0, 0], 'metal')
  m.box([0, 0.171, -0.035], [0.178, 0.024, 0.19], '#eae2d4', 0.011, [0, 0, 0], 'metal')
  m.box([0, 0.144, 0.092], [0.184, 0.038, 0.095], '#2f2722', 0.012, [-0.48, 0, 0], 'metal')
  m.box([0, 0.138, -0.155], [0.186, 0.034, 0.13], '#2c241f', 0.012, [0.36, 0, 0], 'metal')

  // Side intake scoops & side mirrors
  for (const side of [-1, 1]) {
    m.box([side * 0.141, 0.088, -0.105], [0.014, 0.042, 0.085], '#2d2520', 0.004)
    m.box([side * 0.125, 0.131, 0.075], [0.032, 0.016, 0.024], '#362d26', 0.005)
    m.box([side * 0.104, 0.082, 0.0], [0.01, 0.008, 0.14], '#a68a64', 0.002)
  }

  // Headlights & warm amber indicators + continuous rear light bar
  for (const side of [-1, 1]) {
    m.ball([side * 0.106, 0.102, 0.268], [0.022, 0.018, 0.026], '#f5f0e6', [-0.25, 0, 0], 'light')
  }
  m.box([0, 0.104, -0.295], [0.23, 0.014, 0.012], '#9e5344', 0.004, [0, 0, 0], 'light')
  // Dual center exhaust tips
  for (const sx of [-0.026, 0.026]) {
    m.cylinder([sx, 0.042, -0.312], 0.013, 0.013, 0.022, '#695c52', 'metal', [Math.PI / 2, 0, 0])
  }

  // GT3 RS Swan-neck uprights, side endplates & main rear wing
  for (const sx of [-0.068, 0.068]) {
    m.box([sx, 0.158, -0.262], [0.012, 0.085, 0.036], '#29221d', 0.003)
  }
  m.box([0, 0.198, -0.285], [0.285, 0.012, 0.068], '#ded5c6', 0.004, [-0.08, 0, 0], 'metal')
  for (const side of [-1, 1]) {
    m.box([side * 0.145, 0.194, -0.285], [0.010, 0.044, 0.078], '#29221d', 0.003, [-0.06, 0, 0])
  }

  // 4 Wheels (dark matte tire + warm silver-sand rim + mocha brake caliper)
  const wheelCoords: readonly [number, number, number][] = [
    [-0.136, 0.052, 0.192],
    [0.136, 0.052, 0.192],
    [-0.142, 0.055, -0.192],
    [0.142, 0.055, -0.192],
  ]
  for (const [wx, wy, wz] of wheelCoords) {
    const r = wz < 0 ? 0.054 : 0.050
    m.cylinder([wx, wy, wz], r, r, 0.036, '#1f1a16', 'clay', [0, 0, Math.PI / 2])
    const rimX = wx + Math.sign(wx) * 0.005
    m.cylinder([rimX, wy, wz], r * 0.68, r * 0.68, 0.031, '#b8ab96', 'metal', [0, 0, Math.PI / 2])
    m.cylinder([rimX + Math.sign(wx) * 0.002, wy, wz], r * 0.24, r * 0.24, 0.034, '#362d26', 'metal', [0, 0, Math.PI / 2])
    m.box([wx * 0.88, wy, wz - 0.016], [0.018, 0.024, 0.018], '#a68a64', 0.003)
  }

  const group = m.finish()
  group.scale.setScalar(scale)
  return group
}
