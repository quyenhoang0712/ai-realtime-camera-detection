import assert from 'node:assert/strict'
import test from 'node:test'
import { detectInAppBrowser } from '../src/camera/useWebcam.ts'
import { computeInferenceProfile } from '../src/camera/vision/session.ts'

test('detectInAppBrowser identifies Instagram and social WebViews without false positives on Safari/Chrome', () => {
  const igIphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21F90 Instagram 334.0.0.21.92 (iPhone15,3; iOS 17_5; en_US; scale=3.00)'
  const igAndroid = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/124.0.6367.179 Mobile Safari/537.36 Instagram 330.0.0.40.92'
  const fbIos = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 [FBAN/FBIOS;FBAV/460.0.0]'
  const safariIos = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
  const chromeDesktop = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

  assert.equal(detectInAppBrowser(igIphone), true)
  assert.equal(detectInAppBrowser(igAndroid), true)
  assert.equal(detectInAppBrowser(fbIos), true)
  assert.equal(detectInAppBrowser(safariIos), false)
  assert.equal(detectInAppBrowser(chromeDesktop), false)
})

test('computeInferenceProfile scales down resolution and inference rate cleanly for mobile and high-latency devices', () => {
  const desktopWorker = computeInferenceProfile({
    usingMain: false,
    isMobile: false,
    latencyMs: 28,
    hardwareConcurrency: 8,
  })
  assert.deepEqual(desktopWorker, { maxInputEdge: 640, minIntervalMs: 55 })

  const mobileWorker = computeInferenceProfile({
    usingMain: false,
    isMobile: true,
    latencyMs: 35,
    hardwareConcurrency: 6,
  })
  assert.deepEqual(mobileWorker, { maxInputEdge: 480, minIntervalMs: 75 })

  const mobileThrottled = computeInferenceProfile({
    usingMain: false,
    isMobile: true,
    latencyMs: 92,
    hardwareConcurrency: 4,
  })
  assert.deepEqual(mobileThrottled, { maxInputEdge: 480, minIntervalMs: 100 })

  const mobileMainFallback = computeInferenceProfile({
    usingMain: true,
    isMobile: true,
    latencyMs: 85,
    hardwareConcurrency: 4,
  })
  assert.deepEqual(mobileMainFallback, { maxInputEdge: 480, minIntervalMs: 140 })
})
