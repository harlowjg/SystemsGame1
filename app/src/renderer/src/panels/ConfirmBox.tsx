// A small inline question with a confirm and a Cancel button.
import type React from 'react'

export function ConfirmBox(props: { text: string; confirmLabel: string; onConfirm: () => void; onCancel: () => void }): React.JSX.Element {
  return (
    <div className="confirm" role="alertdialog" aria-label={props.text}>
      <div>{props.text}</div>
      <button onClick={props.onConfirm}>{props.confirmLabel}</button>
      <button onClick={props.onCancel}>Cancel</button>
    </div>
  )
}
