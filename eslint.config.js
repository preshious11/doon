const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
  },
  {
    // Colours come from the theme (src/theme). A hex or rgb colour written anywhere else in the app is an error.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/theme/**'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "Literal[value=/^#[0-9a-fA-F]{3,8}$/]",
          message: 'Do not write a colour here. Add it to the theme (src/theme) and use the token.',
        },
        {
          selector: "Literal[value=/^rgba?\(/]",
          message: 'Do not write a colour here. Add it to the theme (src/theme) and use the token.',
        },
        {
          selector: "TemplateElement[value.raw=/^#[0-9a-fA-F]{3,8}$/]",
          message: 'Do not write a colour here. Add it to the theme (src/theme) and use the token.',
        },
      ],
    },
  },
]);
