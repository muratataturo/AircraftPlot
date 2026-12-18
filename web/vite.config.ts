import { defineConfig } from 'vite'
import { copyFileSync, mkdirSync } from 'node:fs'

export default defineConfig({
  base: './',
  plugins: [
    {
      name: 'include-open-source-licenses',
      buildStart() {
        mkdirSync('public/licenses', { recursive: true })
        for (const dependency of [
          '@fontsource-variable/inter',
          '@fontsource/ibm-plex-mono',
          'react',
          'react-dom',
          'scheduler',
          'lucide-react',
          'three',
        ]) {
          copyFileSync(
            'node_modules/' + dependency + '/LICENSE',
            'public/licenses/' + dependency.split('/').pop() + '.txt',
          )
        }
      },
    },
  ],
  build: {
    chunkSizeWarningLimit: 650,
    rolldownOptions: {
      input: { index: 'index.html', examples: 'examples/index.html' },
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules\/three\/build\// },
            { name: 'react', test: /node_modules\/(react|react-dom|scheduler)\// },
          ],
        },
      },
    },
  },
})
