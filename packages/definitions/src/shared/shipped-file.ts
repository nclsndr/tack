/** Whether a source file ships: tests, and the test helpers beside production source, stay behind. */
export const isShippedFile = (path: string): boolean =>
  /\.test\.[cm]?[jt]sx?$|\.test-support\.[cm]?[jt]sx?$/.test(path) === false;
