import { definePlugin } from 'nitro';
import { closeRuntime, disconnectCustomers } from './runtime';

export default definePlugin((app) => {
  // En desarrollo las señales las atiende Vite.
  if (!import.meta.dev)
    for (const signal of ['SIGTERM', 'SIGINT'] as const)
      process.once(signal, () => void disconnectCustomers());
  app.hooks.hook('close', closeRuntime);
});
