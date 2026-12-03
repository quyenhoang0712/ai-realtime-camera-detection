import { I18nProvider } from './i18n'
import { VisionRoom } from './rooms/node_01/vision/VisionRoom'
import { TransitionController } from './transition/TransitionController'

function SoftlabShell() {
  return (
    <TransitionController
      onRenderRoom={({
        roomId,
        loadAttempt,
        revealStage,
        reconstructionRef,
        onSceneReady,
        onSceneError,
        onExitToTerminal,
      }) => (
        <VisionRoom
          key={`${roomId}-${loadAttempt}`}
          visible={revealStage !== 'hidden'}
          revealStage={revealStage}
          reconstructionRef={reconstructionRef}
          onSceneReady={onSceneReady}
          onSceneError={onSceneError}
          onExitToTerminal={onExitToTerminal}
        />
      )}
    />
  )
}

export default function App() {
  return (
    <I18nProvider>
      <SoftlabShell />
    </I18nProvider>
  )
}
