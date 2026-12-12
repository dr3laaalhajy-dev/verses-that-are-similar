import React from 'react';
import { motion } from 'framer-motion';
import { Mic, CheckCircle, BookOpen } from 'lucide-react';
import { HubScreen, HubHeader, HubGroupLabel, HubGroup, HubRow, HubBackButton } from './hub/HubList';

interface SkillsMenuProps {
  onBack: () => void;
  onSelectMode: (mode: 'audio' | 'complete' | 'surah') => void;
  title?: string;
  subtitle?: string;
  hideAudio?: boolean;
  hideComplete?: boolean;
  hideSurah?: boolean;
}

/** Mode list of the skills challenge (and the speed challenge): same look as the settings screen. */
const SkillsMenu: React.FC<SkillsMenuProps> = ({
  onBack,
  onSelectMode,
  title = 'تحدي المهارات',
  subtitle = 'اختر نمط التحدي الذي تفضله لتبدأ الرحلة',
  hideAudio = false,
  hideComplete = false,
  hideSurah = false
}) => {
  const allModes = [
    {
      id: 'audio' as const,
      hidden: hideAudio,
      title: 'التحدي الصوتي',
      description: 'اقرأ الآية الكريمة بصوتك وتحقق من ضبطك للمتشابهات من خلال التلاوة المباشرة',
      icon: <Mic className="w-5 h-5" />,
      bg: '#d1fae5',
      color: '#065f46'
    },
    {
      id: 'complete' as const,
      hidden: hideComplete,
      title: 'تحدي إكمال الآية',
      description: 'اختبر قوة حفظك من خلال اختيار التكملة الصحيحة للآيات المتشابهة من بين عدة خيارات',
      icon: <CheckCircle className="w-5 h-5" />,
      bg: '#fef3c7',
      color: '#b45309'
    },
    {
      id: 'surah' as const,
      hidden: hideSurah,
      title: 'تحديد اسم السورة',
      description: 'تحدَّ نفسك في معرفة السور التي وردت فيها هذه الآيات المتشابهة بدقة عالية',
      icon: <BookOpen className="w-5 h-5" />,
      bg: '#e0e7ff',
      color: '#4338ca'
    },
  ];

  const modes = allModes.filter(m => !m.hidden);

  return (
    <motion.div initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }} dir="rtl">
      <HubScreen>
        <div className="mb-3">
          <HubBackButton label="العودة للتحديات" onClick={onBack} />
        </div>
        <HubHeader title={title} sub={subtitle} />

        <HubGroupLabel>أنماط التحدي</HubGroupLabel>
        <HubGroup>
          {modes.map((mode) => (
            <HubRow
              key={mode.id}
              id={`skills-${mode.id}`}
              icon={mode.icon}
              bg={mode.bg}
              color={mode.color}
              title={mode.title}
              sub={mode.description}
              onClick={() => onSelectMode(mode.id)}
            />
          ))}
        </HubGroup>
        <p className="text-xs text-[#78716c] dark:text-regalGold-300/75 mt-3 mx-1.5 leading-relaxed">
          كل نمط صُمم ليختبر حفظك للمتشابهات من زاوية مختلفة.
        </p>
      </HubScreen>
    </motion.div>
  );
};

export default SkillsMenu;
