import { AlertTriangle, Check, ChevronDown } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useChatStore } from '../../stores/chatStore';
import type { PublicModelOption } from '../../types/contract';

/**
 * Foreground-only Model Selector.
 * Strictly ONLY lists enabled provider models returned by GET /api/models.
 * Never displays API keys, reasoning effort, context mode, compaction thresholds, or base URLs.
 */
export function ModelSelector({ onNavigateAdmin }: { onNavigateAdmin: () => void }) {
  const models = useChatStore((s) => s.models);
  const hasEnabledProvider = useChatStore((s) => s.hasEnabledProvider);
  const selectedModelKey = useChatStore((s) => s.selectedModelKey);
  const setSelectedModelKey = useChatStore((s) => s.setSelectedModelKey);

  const [open, setOpen] = useState(false);
  const [focusIdx, setFocusIdx] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const grouped = useMemo(() => {
    const map = new Map<string, PublicModelOption[]>();
    for (const m of models) {
      const list = map.get(m.providerLabel) || [];
      list.push(m);
      map.set(m.providerLabel, list);
    }
    return [...map.entries()];
  }, [models]);

  const selectedModel = useMemo(
    () => models.find((m) => m.key === selectedModelKey) || models[0] || null,
    [models, selectedModelKey],
  );

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFocusIdx((idx) => (models.length ? (idx + 1) % models.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFocusIdx((idx) => (models.length ? (idx - 1 + models.length) % models.length : 0));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const chosen = models[focusIdx];
        if (chosen) {
          setSelectedModelKey(chosen.key);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, models, focusIdx, setSelectedModelKey]);

  if (!hasEnabledProvider || models.length === 0) {
    return (
      <button
        type="button"
        className="model-selector-trigger is-empty"
        onClick={onNavigateAdmin}
        title="尚未配置模型供应商 API Key，点击前往后台配置"
      >
        <AlertTriangle size={13} strokeWidth={2} />
        <span>未配置模型</span>
      </button>
    );
  }

  let flatIndex = -1;

  return (
    <div className="model-selector-wrap" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className="model-selector-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="选择对话模型"
        onClick={() => {
          const curIdx = models.findIndex((m) => m.key === selectedModel?.key);
          setFocusIdx(curIdx >= 0 ? curIdx : 0);
          setOpen((v) => !v);
        }}
      >
        <span>{selectedModel?.label || '选择模型'}</span>
        <ChevronDown size={13} strokeWidth={2} />
      </button>

      {open && (
        <div
          className="popover-panel model-popover glass-popover anim-popover"
          role="listbox"
          aria-label="可用模型列表"
        >
          {grouped.map(([providerLabel, list]) => (
            <div key={providerLabel}>
              <div className="model-group-label">{providerLabel}</div>
              {list.map((option) => {
                flatIndex += 1;
                const isSelected = option.key === selectedModel?.key;
                const isFocused = flatIndex === focusIdx;
                return (
                  <button
                    key={option.key}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`model-option-btn${isSelected ? ' is-selected' : ''}${isFocused ? ' is-focused' : ''}`}
                    onClick={() => {
                      setSelectedModelKey(option.key);
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                      <span
                        style={{
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {option.label}
                      </span>
                      {option.isDefault && <span className="model-default-tag">默认</span>}
                    </span>
                    {isSelected && <Check size={14} strokeWidth={2.2} />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
