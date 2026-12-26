import next from 'eslint-config-next';

const config = [
  { ignores: ['public/vendor/**', '.next/**', 'node_modules/**', 'packages/**', 'next-env.d.ts', 'var/**'] },
  ...next,
  { rules: { '@next/next/no-img-element': 'off', 'react/no-unescaped-entities': 'off' } }
];
export default config;
