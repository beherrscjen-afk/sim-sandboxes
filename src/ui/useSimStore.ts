import { useEffect, useSyncExternalStore } from 'react';
import { SimController, SimSnapshot } from '../engine/index.ts';

let sharedController: SimController | null = null;

export function getSimController(): SimController {
  if (!sharedController) {
    sharedController = new SimController({ autoStart: false });
  }
  return sharedController;
}

export function useSimLifecycle(): SimController {
  const controller = getSimController();
  useEffect(() => {
    controller.start();
    return () => {
      controller.stop();
    };
  }, [controller]);
  return controller;
}

export function useSimSlice<T>(selector: (snapshot: SimSnapshot) => T): T {
  const controller = getSimController();
  return useSyncExternalStore(
    controller.subscribe,
    () => selector(controller.getSnapshot()),
    () => selector(controller.getSnapshot()),
  );
}
