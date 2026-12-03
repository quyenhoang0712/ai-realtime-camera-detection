import { Suspense } from 'react'
import { I18nProvider } from './i18n'
import { getRoomComponent } from './rooms/roomLoader'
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
      }) => {
        const RoomComponent = getRoomComponent(roomId)
        if (!RoomComponent) return null
        return (
          <Suspense fallback={null} key={`${roomId}-${loadAttempt}`}>
            <RoomComponent
              visible={revealStage !== 'hidden'}
              revealStage={revealStage}
              reconstructionRef={reconstructionRef}
              onSceneReady={onSceneReady}
              onSceneError={onSceneError}
              onExitToTerminal={onExitToTerminal}
            />
          </Suspense>
        )
      }}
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
