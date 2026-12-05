export function sqliteUrl(projectPath: string): string {
  const normalized = projectPath.replaceAll("\\", "/").replace(/\/+$/u, "");
  return `sqlite:${normalized}/.joy/index.sqlite`;
}
