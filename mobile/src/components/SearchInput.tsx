import { useRef } from "react";
import { CloseIcon, SearchIcon } from "./Icons";

interface SearchInputProps {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}

export function SearchInput({ value, placeholder, onChange }: SearchInputProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="search">
      <SearchIcon size={16} />
      <input
        ref={inputRef}
        aria-label={placeholder}
        value={value}
        placeholder={placeholder}
        inputMode="search"
        onChange={(event) => onChange(event.target.value)}
      />
      {value.length > 0 && (
        <button
          type="button"
          className="search-clear"
          aria-label="清空搜索"
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            onChange("");
            inputRef.current?.focus({ preventScroll: true });
          }}
        >
          <CloseIcon size={16} />
        </button>
      )}
    </div>
  );
}
