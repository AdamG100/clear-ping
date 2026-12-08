/**
 * A custom notification's title and body, with the details of the alert filled
 * in where the placeholders are. Pure: the form shows a live preview with it.
 */

export const TEMPLATE_PLACEHOLDERS = ['monitor', 'group', 'condition', 'value', 'probes', 'since', 'state'] as const;
export type TemplatePlaceholder = (typeof TEMPLATE_PLACEHOLDERS)[number];

export type TemplateValues = Record<TemplatePlaceholder, string>;

/** Fill each {placeholder} in; one that is not a placeholder is left as typed. */
export function renderTemplate(template: string, values: TemplateValues): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    (TEMPLATE_PLACEHOLDERS as readonly string[]).includes(name) ? values[name as TemplatePlaceholder] : whole
  );
}

/** What the preview shows: an example monitor failing. */
export const SAMPLE_VALUES: TemplateValues = {
  monitor: 'Example monitor',
  group: 'Web servers',
  condition: 'Latency above 200 ms',
  value: '412 ms',
  probes: '2 of 3 failing',
  since: '14:05',
  state: 'firing',
};

export const MAX_TEMPLATE_TITLE = 200;
export const MAX_TEMPLATE_BODY = 2000;
