const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

// Colours come from the theme (src/theme). A hex or rgb colour written anywhere else in the app is an error.
const COLOUR = /^(#[0-9a-fA-F]{3,8}|rgba?\()/;
const noColourLiterals = {
  meta: {
    type: 'problem',
    schema: [],
    messages: { colour: 'Do not write a colour here. Add it to the theme (src/theme) and use the token.' },
  },
  create(context) {
    return {
      Literal(node) {
        if (typeof node.value === 'string' && COLOUR.test(node.value)) context.report({ node, messageId: 'colour' });
      },
      TemplateElement(node) {
        if (COLOUR.test(node.value.raw)) context.report({ node, messageId: 'colour' });
      },
    };
  },
};

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/theme/**'],
    plugins: { doon: { rules: { 'no-colour-literals': noColourLiterals } } },
    rules: { 'doon/no-colour-literals': 'error' },
  },
]);
