export const within = <T>(cwd: string, given: Readonly<NodeJS.ProcessEnv>, body: () => T): T => {
  const cwdBefore = process.cwd();
  const envBefore = process.env;
  process.chdir(cwd);
  process.env = { ...given };
  try {
    return body();
  } finally {
    process.env = envBefore;
    process.chdir(cwdBefore);
  }
};
