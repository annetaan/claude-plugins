export type Version = readonly [number, number, number];

const THREE_INTEGERS = /^(\d+)\.(\d+)\.(\d+)$/u;

const WORKING_TREE = " (working tree)";

export const versionOf = (text: string): Version | null => {
  const [, major, minor, patch] = THREE_INTEGERS.exec(text) ?? [];
  return major === undefined || minor === undefined || patch === undefined
    ? null
    : [Number(major), Number(minor), Number(patch)];
};

export const compareVersions = (a: Version, b: Version): number =>
  a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

export type PluginVersion = { readonly version: string; readonly released: boolean };

export const versionText = ({ version, released }: PluginVersion): string =>
  released ? version : `${version}${WORKING_TREE}`;

export const pluginVersionOf = (text: string): PluginVersion | null => {
  const released = !text.endsWith(WORKING_TREE);
  const version = released ? text : text.slice(0, -WORKING_TREE.length);
  return versionOf(version) === null ? null : { version, released };
};
