import styled from 'styled-components'

interface SettingItemContainerProps {
  $direction?: 'row' | 'column'
  $settingKey?: string
}

export const SettingItemContainer = styled.div.attrs<SettingItemContainerProps>((props) => ({
  'data-setting-key': props.$settingKey,
  tabIndex: props.$settingKey ? -1 : undefined,
}))`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${(props) => (props.$direction === 'column' ? '8px' : '16px')};
  min-width: 0;
  margin: 0;
  padding: 10px 0;
  border-bottom: 1px solid color-mix(in srgb, var(--mf-ui-border-subtle) 50%, transparent);
  scroll-margin-top: 24px;

  &:focus-visible {
    outline: none;

    > :first-child {
      text-decoration-line: underline;
      text-underline-offset: 2px;
    }
  }

  &:last-child {
    border-bottom: 0;
  }

  > * {
    min-width: 0;
    max-width: 100%;
  }

  ${(props) =>
    props.$direction === 'column' &&
    `
      align-items: stretch;
      flex-direction: column;
    `}

  .setting-item__control {
    flex: 0 0 auto;
    width: 240px;
    max-width: 45%;
  }

  @container settings (width < 32rem) {
    &:has(> .setting-item__control) {
      flex-direction: column;
      align-items: stretch;
      gap: 8px;
    }

    .setting-item__control {
      width: 100%;
      max-width: 100%;
    }
  }

  .setting-item__slider {
    flex: 1;
    width: auto;
    min-width: 0;
    box-sizing: border-box;
  }
`
