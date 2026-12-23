import { IconArrowUpRight } from '@tabler/icons-react';

export function CommercialTocCard({ locale }: { locale: 'en' | 'zh' }) {
  const chinese = locale === 'zh';
  const href = chinese
    ? 'https://office.flyfish.dev/?from=docs-toc'
    : 'https://office.flyfish.dev/en-US/?from=docs-toc';

  return (
    <a className="fv-toc-commercial" href={href} target="_blank" rel="noopener noreferrer">
      <span className="fv-toc-commercial__eyebrow">{chinese ? '商业版' : 'Commercial'}</span>
      <strong>{chinese ? '需要更高 Office 还原度？' : 'Need higher Office fidelity?'}</strong>
      <small>
        {chinese
          ? '了解商业版自研 Office 引擎与商业授权'
          : 'Explore the Commercial Edition and its self-developed Office engine'}
      </small>
      <span className="fv-toc-commercial__link">
        {chinese ? '查看商业版' : 'View Commercial'}
        <IconArrowUpRight size={14} stroke={1.9} aria-hidden="true" />
      </span>
    </a>
  );
}
