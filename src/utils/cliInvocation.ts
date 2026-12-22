import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';

interface Invocation {
  file: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  windowsVerbatimArguments?: boolean;
}

async function isFile(file: string): Promise<boolean> {
  return (await stat(file).catch(() => undefined))?.isFile() ?? false;
}

export async function workingDirectoryError(cwd: string): Promise<string | null> {
  try {
    if ((await stat(cwd)).isDirectory()) return null;
    return `Working folder is not a directory: ${cwd}`;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || code === 'ENOTDIR'
      ? `Working folder no longer exists: ${cwd}`
      : `Cannot access working folder: ${cwd}`;
  }
}

export async function cliInvocation(file: string, args: string[], env: NodeJS.ProcessEnv): Promise<Invocation> {
  if (process.platform !== 'win32') return { file, args, env };
  if (/\.ps1$/i.test(file)) throw new Error('Select the CLI executable or its npm .cmd shim');
  if (!/\.(cmd|bat)$/i.test(file)) return { file, args, env };

  // An npm shim invokes a Node entry point relative to the shim. Launching
  // that entry point preserves newlines and arbitrary arguments on Windows.
  const shim = await readFile(file, 'utf8');
  const entry = shim.match(/"%_prog%"\s+"%dp0%[\\/]([^"\r\n]+)"\s+%\*/i)?.[1];
  if (entry) {
    const dir = path.dirname(file);
    const target = path.resolve(dir, entry);
    const modules = path.basename(dir).toLowerCase() === '.bin' ? path.dirname(dir) : path.join(dir, 'node_modules');
    const within = path.relative(modules, target);
    if (within && within !== '..' && !within.startsWith('..' + path.sep) && !path.isAbsolute(within) && await isFile(target)) {
      const adjacent = path.join(dir, 'node.exe');
      return { file: await isFile(adjacent) ? adjacent : 'node.exe', args: [target, ...args], env };
    }
  }

  // Legacy wrappers can still be used with simple flags. Cmd's parser cannot
  // safely carry arbitrary prompt text or quotes through a batch wrapper.
  if (args.some((arg) => !/^[a-zA-Z0-9 _.:/\\=+@,-]*$/.test(arg))) {
    throw new Error('This Windows batch wrapper cannot receive these CLI arguments. Select the native executable or a standard npm shim.');
  }
  const command = ['"%VULGR_CLI_WRAPPER%"', ...args.map((arg) => `"${arg}"`)].join(' ');
  return {
    file: env.ComSpec || 'cmd.exe',
    args: ['/d', '/s', '/v:off', '/c', `"${command}"`],
    env: { ...env, VULGR_CLI_WRAPPER: file },
    windowsVerbatimArguments: true,
  };
}
