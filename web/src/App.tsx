import { Suspense } from 'react'
import { I18nProvider } from './i18n'
import { PipCompanion, PipLoader, PipProvider } from './pip'
import { getRoomComponent } from './rooms/roomLoader'
import { TransitionController } from './transition/TransitionController'

function SoftlabShell() {
  return (
    <>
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
            <Suspense
              fallback={
                <div className="pip-room-loader" aria-live="polite">
                  <PipLoader size={42} label="Loading room…" />
                </div>
              }
              key={`${roomId}-${loadAttempt}`}
            >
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
      <PipCompanion />
    </>
  )
}

export default function App() {
  return (
    <I18nProvider>
      <PipProvider>
        <SoftlabShell />
      </PipProvider>
    </I18nProvider>
  )
}
