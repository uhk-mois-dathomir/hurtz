import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import { csText } from './texts';
import { translateText } from './translate';
import { translateValidationMessage } from './validation';
import { DEFAULT_RETURN_INSTRUCTIONS, localizeBranchInstructions } from './branch-instructions';
import { setLanguage } from './language-store';

const sources = import.meta.glob('../../features/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const translatedProps = new Set([
  'title',
  'description',
  'confirmLabel',
  'cancelLabel',
  'label',
  'loadingLabel',
]);
describe('complete application language catalogue', () => {
  it('covers literal interface labels, dialog copy and validation messages', () => {
    const missing: string[] = [];
    const check = (value: string, file: string) => {
      if (
        /[A-Za-z]/.test(value) &&
        !csText[value] &&
        !['SUV', 'VIN', 'Premium', 'Diesel', 'E-mail'].includes(value)
      )
        missing.push(`${file}: ${value}`);
    };
    for (const [file, raw] of Object.entries(sources)) {
      if (file.includes('.spec.') || typeof raw !== 'string') continue;
      const source = ts.createSourceFile(
        file,
        raw,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX,
      );
      const literals = (node: ts.Node) => {
        if (ts.isStringLiteral(node)) check(node.text, file);
        else if (ts.isConditionalExpression(node)) {
          literals(node.whenTrue);
          literals(node.whenFalse);
        }
      };
      const visit = (node: ts.Node) => {
        if (ts.isCallExpression(node) && node.expression.getText(source) === 'tr')
          node.arguments.forEach(literals);
        if (ts.isPropertyAssignment(node) && node.name.getText(source) === 'message')
          literals(node.initializer);
        if (
          ts.isJsxAttribute(node) &&
          translatedProps.has(node.name.getText(source)) &&
          node.initializer &&
          ts.isStringLiteral(node.initializer)
        ) {
          const tag = node.parent.parent.tagName.getText(source);
          if (
            ['ConfirmDialog', 'BackLink', 'QueryPanel', 'LoadingPanel', 'PageHeader'].includes(tag)
          )
            literals(node.initializer);
        }
        ts.forEachChild(node, visit);
      };
      visit(source);
    }
    expect([...new Set(missing)]).toEqual([]);
  });
  it('translates framework validation without leaking unknown provider text into Czech', () => {
    expect(translateText('Too small: expected string to have >=2 characters', 'cs')).toContain('2');
    expect(translateValidationMessage('openingHours must be an array', 'cs')).toBe(
      'Zadejte seznam hodnot.',
    );
    expect(translateValidationMessage('new provider constraint', 'cs')).toBe(
      'Zkontrolujte zadaný údaj.',
    );
    expect(translateValidationMessage('new provider constraint', 'en')).toBe(
      'new provider constraint',
    );
  });
  it('localizes standard instructions while preserving custom branch content', () => {
    try {
      setLanguage('en');
      expect(localizeBranchInstructions(DEFAULT_RETURN_INSTRUCTIONS)).toContain('Park the vehicle');
      expect(localizeBranchInstructions('Custom branch instruction')).toBe(
        'Custom branch instruction',
      );
      setLanguage('cs');
      expect(localizeBranchInstructions(DEFAULT_RETURN_INSTRUCTIONS)).toBe(
        DEFAULT_RETURN_INSTRUCTIONS,
      );
    } finally {
      setLanguage('cs');
    }
  });
});
