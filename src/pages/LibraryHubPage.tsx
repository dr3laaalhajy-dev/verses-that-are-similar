import React from 'react';
import { motion } from 'framer-motion';
import { BookMarked, BookOpen, LibraryBig, PlayCircle, ScrollText, Sunrise } from 'lucide-react';
import { View } from '../types/challenges';
import { Link } from '../components/common/Link';
import { ErrorBoundary } from '../components/common/ErrorBoundary';
import { useApp } from '../contexts/AppContext';
import { router } from '../services/router';
import { GuideButton } from '../components/guide/GuideModal';
import { HubScreen, HubHeader, HubGroupLabel, HubGroup, HubRow, HubBadge } from '../components/hub/HubList';

export interface LibraryHubPageProps {
  setView: (view: View) => void;
  setSelectedSurahId: (id: any) => void;
  setSelectedJuz: (juz: any) => void;
  setIsSearchSubmitted: (isSubmitted: boolean) => void;
  setIsPageModeActive: (isActive: boolean) => void;
  setSelectedAdhkarCategoryId: (id: any) => void;
  setSelectedHadith: (hadith: any) => void;
  systemSettings?: {
    hideIslamicVideos?: boolean;
    [key: string]: any;
  };
}

export const LibraryHubPage: React.FC<LibraryHubPageProps> = ({
  setView,
  setSelectedSurahId,
  setSelectedJuz,
  setIsSearchSubmitted,
  setIsPageModeActive,
  setSelectedAdhkarCategoryId,
  setSelectedHadith,
  systemSettings
}) => {
  const app = useApp();

  // الانتقال المباشر لصفحات المصحف الشريف في وضع SPA كامل بدون Hard Reload
  const handleOpenMushaf = (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setIsPageModeActive(true);
    setSelectedSurahId(null);
    setSelectedJuz(null);
    setIsSearchSubmitted(false);
    setView('mushaf');
    if (app?.setIsPageModeActive) app.setIsPageModeActive(true);
    if (app?.setView) app.setView('mushaf');
    router.push('/mushaf');
  };

  return (
    <ErrorBoundary
      fallbackTitle="تعذر عرض قسم المكتبة"
      fallbackMessage="حدث خطأ غير متوقع أثناء تحميل عناصر المكتبة. يمكنك إعادة المحاولة أو الانتقال للرئيسية."
    >
      <motion.div
        key="library"
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.98 }}
      >
        <HubScreen>
          <HubHeader
            title="المكتبة والعلوم الشرعية"
            sub="المصحف الشريف، الأذكار، الأحاديث، وتفاسير القرآن الكريم"
          >
            <GuideButton topicId="library" />
          </HubHeader>

          <HubGroupLabel>القرآن والسنة</HubGroupLabel>
          <HubGroup>
            {/* المصحف: انتقال مباشر داخل التطبيق بلا إعادة تحميل */}
            <HubRow
              id="mushaf"
              icon={<BookOpen className="w-5 h-5" />}
              bg="#dbeafe"
              color="#1d4ed8"
              title="المصحف الشريف"
              badge={<HubBadge tone="stone">القرآن الكريم</HubBadge>}
              sub="تصفح القرآن الكريم كاملاً بالرسم العثماني المقروء"
              onClick={handleOpenMushaf}
            />
            <HubRow
              id="adhkar"
              as={Link}
              href="/library/adhkar"
              prefetch={false}
              icon={<Sunrise className="w-5 h-5" />}
              bg="#e0e7ff"
              color="#4338ca"
              title="أذكار المسلم"
              badge={<HubBadge tone="stone">حصن المسلم</HubBadge>}
              sub="أذكار الصباح والمساء واليوم والليلة بالأدعية الصحيحة المأثورة"
              onClick={() => {
                setView('adhkar');
                setSelectedAdhkarCategoryId(null);
              }}
            />
            <HubRow
              id="hadith"
              as={Link}
              href="/library/hadith"
              prefetch={false}
              icon={<ScrollText className="w-5 h-5" />}
              bg="#ccfbf1"
              color="#0f766e"
              title="الأربعون النووية"
              badge={<HubBadge tone="stone">السنة النبوية</HubBadge>}
              sub="قراءة وشرح وتبسيط أحاديث الأربعين النووية الشريفة"
              onClick={() => {
                setView('hadith');
                setSelectedHadith(null);
              }}
            />
          </HubGroup>

          <HubGroupLabel>كتب ومراجع</HubGroupLabel>
          <HubGroup>
            <HubRow
              id="book"
              as={Link}
              href="/library/book"
              prefetch={false}
              icon={<BookMarked className="w-5 h-5" />}
              bg="#fef3c7"
              color="#b45309"
              title="كتاب المتشابهات"
              sub="كتاب آيات متشابهات الألفاظ للشيخ عبد المحسن بن حمد العباد البدر"
              onClick={() => setView('book')}
            />
            <HubRow
              id="encyclopedia"
              as={Link}
              href="/library/encyclopedia"
              prefetch={false}
              icon={<LibraryBig className="w-5 h-5" />}
              bg="#f3e8ff"
              color="#7e22ce"
              title="الموسوعة"
              sub="موسوعة العلوم الشرعية وتوجيه متشابهات القرآن"
              onClick={() => setView('encyclopedia')}
            />
          </HubGroup>

          {/* المكتبة المرئية (يمكن إخفاؤها من الإدارة) */}
          {!systemSettings?.hideIslamicVideos && (
            <>
              <HubGroupLabel>مرئيات</HubGroupLabel>
              <HubGroup>
                <HubRow
                  id="islamic-videos"
                  as={Link}
                  href="/library/islamic_videos"
                  prefetch={false}
                  icon={<PlayCircle className="w-5 h-5" />}
                  bg="#d1fae5"
                  color="#065f46"
                  title="المكتبة المرئية"
                  sub="دروس وشروحات ومواعظ مرئية مبوبة لكبار العلماء والدعاة"
                  onClick={() => setView('islamic_videos')}
                />
              </HubGroup>
            </>
          )}
        </HubScreen>
      </motion.div>
    </ErrorBoundary>
  );
};

export default LibraryHubPage;
