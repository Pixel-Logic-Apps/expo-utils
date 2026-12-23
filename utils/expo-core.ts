/** A versão do expo-modules-core do binário, e não a do JS: o OTA leva JS novo para binário antigo. */
const core = (globalThis as {expo?: {expoModulesCoreVersion?: {major: number; minor: number; patch: number}}}).expo?.expoModulesCoreVersion;

/** O binário traz pelo menos esta versão. Sem como saber, `false`. */
export const hasExpoCore = (major: number, minor: number, patch = 0): boolean => {
    if (!core) return false;
    if (core.major !== major) return core.major > major;
    return core.minor === minor ? core.patch >= patch : core.minor > minor;
};
