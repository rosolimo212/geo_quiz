// Утилита подстановки именованных параметров вида {key} в локализованные шаблоны из @geo/content.

export type TemplateParams = Record<string, string | number>;

export function formatText(template: string, params: TemplateParams = {}): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => {
    const val = params[key];
    if (val === undefined || val === null) {
      return '';
    }
    return typeof val === 'number' && !Number.isFinite(val) ? '0' : String(val);
  });
}
