import React from 'react';
import { useTranslation } from 'react-i18next';
import { Globe, Check, ChevronDown } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { SUPPORTED_LANGUAGES, changeLanguage } from '@/i18n';
import { cn } from '@/lib/utils';

export interface LanguageSelectorProps {
  className?: string;
  variant?: 'outline' | 'ghost' | 'default';
  compact?: boolean;
}

export const LanguageSelector: React.FC<LanguageSelectorProps> = ({
  className,
  variant = 'outline',
  compact = false,
}) => {
  const { i18n } = useTranslation();
  const currentLangCode = (i18n.language || 'en').split('-')[0];

  const currentLanguage =
    SUPPORTED_LANGUAGES.find((lang) => lang.code === currentLangCode) ||
    SUPPORTED_LANGUAGES[0];

  const handleSelectLanguage = (code: string) => {
    changeLanguage(code);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={variant}
          size="sm"
          aria-label="Select Language"
          className={cn(
            'flex items-center gap-1.5 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 shadow-xs transition-colors font-medium text-xs sm:text-sm select-none',
            className
          )}
        >
          <Globe className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={1.75} />
          <span className={cn('font-semibold', compact ? 'hidden sm:inline' : 'inline')}>
            {currentLanguage.nativeName}
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0 opacity-70" strokeWidth={1.75} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        className="w-48 p-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg rounded-xl z-50 animate-in fade-in-50 zoom-in-95 duration-150"
      >
        <div className="px-2 py-1 text-[10px] font-mono font-semibold tracking-wider text-slate-400 dark:text-slate-500 uppercase">
          Select Language / ಭಾಷೆ
        </div>
        {SUPPORTED_LANGUAGES.map((lang) => {
          const isSelected = lang.code === currentLangCode;
          return (
            <DropdownMenuItem
              key={lang.code}
              onClick={() => handleSelectLanguage(lang.code)}
              className={cn(
                'flex items-center justify-between px-2.5 py-2 rounded-lg text-xs sm:text-sm font-medium cursor-pointer transition-colors',
                isSelected
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 font-semibold'
                  : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
              )}
            >
              <div className="flex flex-col">
                <span className="leading-tight">{lang.nativeName}</span>
                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-normal">
                  {lang.name}
                </span>
              </div>
              {isSelected && <Check className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" strokeWidth={1.75} />}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default LanguageSelector;

