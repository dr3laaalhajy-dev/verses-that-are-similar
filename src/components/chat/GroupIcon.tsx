import React from 'react';

/** The numbers are saved with the group (1 to 12, 1 to 8): the order never changes. Each has its picture, `public/group-icons/<number>.webp`. */
export const GROUP_SHAPES: ReadonlyArray<{ name: string }> = [
  { name: 'قبة الصخرة' }, { name: 'القرآن الكريم' }, { name: 'الكعبة المشرفة' }, { name: 'المئذنة' },
  { name: 'الأسطرلاب' }, { name: 'الفانوس' }, { name: 'المحراب' }, { name: 'الباب الأندلسي' },
  { name: 'الزخرفة الهندسية' }, { name: 'المبخرة والدلة' }, { name: 'سجادة الصلاة' }, { name: 'شجرة الزيتون' },
];
export const GROUP_TINTS: ReadonlyArray<{ name: string; tint: string }> = [
  { name: 'أخضر', tint: 'bg-[#064e3b]' }, { name: 'أزرق', tint: 'bg-[#0a4a5e]' }, { name: 'كحلي', tint: 'bg-[#1e3a8a]' }, { name: 'بنفسجي', tint: 'bg-[#5b21b6]' },
  { name: 'خمري', tint: 'bg-[#881337]' }, { name: 'بني', tint: 'bg-[#6b4a1e]' }, { name: 'ذهبي', tint: 'bg-[#92600a]' }, { name: 'رمادي', tint: 'bg-[#44403c]' },
];

/** The drawing alone, round. */
export const GroupShape: React.FC<{ icon: number; className?: string }> = ({ icon, className = '' }) => (
  <img src={`/group-icons/${GROUP_SHAPES[icon - 1] ? icon : 1}.webp`} alt="" width={256} height={256} decoding="async" draggable={false} className={`rounded-full object-cover bg-[#f7f2e8] ${className}`} />
);

/** The picture of a group: its drawing in a ring of its colour. `className` gives its size. */
export const GroupIcon: React.FC<{ icon: number; color: number; className?: string }> = ({ icon, color, className = 'w-12 h-12' }) => {
  const { tint } = GROUP_TINTS[color - 1] ?? GROUP_TINTS[0];
  return (
    <span aria-hidden="true" className={`${className} ${tint} shrink-0 rounded-full flex items-center justify-center`}>
      <GroupShape icon={icon} className="w-[91%] h-[91%]" />
    </span>
  );
};
