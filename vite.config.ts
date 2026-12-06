import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const cliBaseArg = process.argv.find((a) => a.startsWith('--base='));
  const cliBase = cliBaseArg ? cliBaseArg.split('=')[1] : null;
  const rawBase = cliBase || process.env.VITE_BASE_PATH || env.VITE_BASE_PATH || '/';
  const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;
  const hasAuthenticAudio =
    command === 'serve' &&
    mode !== 'test' &&
    fs.existsSync(path.resolve(process.cwd(), 'public', 'sounds', 'authentic'));

  let resolvedCommand = '';
  let resolvedOutDir = 'dist';

  return {
    base,
    define: {
      __AUTHENTIC_AUDIO_AVAILABLE__: JSON.stringify(hasAuthenticAudio),
    },
    plugins: [
      react(),
      {
        name: 'production-asset-protection',
        apply: 'build',
        configResolved(config) {
          resolvedCommand = config.command;
          resolvedOutDir = config.build.outDir;
        },
        closeBundle() {
          // Strictly guard cleanup: execute ONLY for production build commands, never serve or preview
          if (resolvedCommand !== 'build') {
            return;
          }

          const buildDir = path.resolve(process.cwd(), resolvedOutDir);
          // Safety guard: ensure cleanup operates strictly inside the project root and not on root or public
          if (!buildDir.startsWith(process.cwd()) || buildDir === process.cwd() || buildDir === path.resolve(process.cwd(), 'public')) {
            throw new Error(`[Vite Security] Refusing to run cleanup on invalid output directory: ${buildDir}`);
          }

          // 1. Unconditionally purge proprietary Windows audio from ALL production build outputs.
          // Authentic XP WAV assets are local-only and must never enter public distribution.
          const audioTarget = path.resolve(buildDir, 'sounds', 'authentic');
          if (fs.existsSync(audioTarget)) {
            fs.rmSync(audioTarget, { recursive: true, force: true });
            console.log(`[Vite] Purged proprietary audio from production build output: ${audioTarget}`);
          }

          // Hardened security verification: Ensure zero proprietary audio assets exist in build output
          if (fs.existsSync(audioTarget)) {
            const files = fs.readdirSync(audioTarget);
            if (files.length > 0) {
              throw new Error(`[Vite Security Violation] Proprietary audio files detected in build output: ${files.join(', ')}`);
            }
          }
        },
      },
    ],
  };
});
