interface AppLike {
  getName(): string;
  isPackaged: boolean;
}

const isDev = (app: AppLike) => {
  const isEnvSet = "ELECTRON_IS_DEV" in process.env;
  const getFromEnv =
    Number.parseInt(process.env.ELECTRON_IS_DEV ?? "", 10) === 1;
  return isEnvSet ? getFromEnv : !app.isPackaged;
};

// Like kitch, itch's own canary: always runs the latest butler, which is the
// one that can install externally hosted uploads.
const isCanary = (app: AppLike) => app.getName() === "kitchen";

const envName = (app: AppLike) =>
  process.env.NODE_ENV || (isDev(app) ? "development" : "production");

export default {
  isCanary,
  envName,
  integrationTests: !!process.env.ITCH_INTEGRATION_TESTS,
  channel: (app: AppLike) => (isCanary(app) ? "canary" : "stable"),
  appName: (app: AppLike) => (isCanary(app) ? "kitchen" : "itch"),
  development: (app: AppLike) => envName(app) === "development",
  production: (app: AppLike) => envName(app) === "production",
};
