import type { EditorLanguage } from './editor-settings.ts'

// Webview-only messages. Commands and VS Code notifications use the workbench language.
const en = {
  loading: 'Loading MarkFlowy…',
  recover: 'Recover Draft in VS Code',
  draft:
    'This edit could overwrite source text. It was reverted and kept as a draft. You can still edit elsewhere.',
  partial:
    'Some content is only fully visible in the source. It is preserved while you edit elsewhere.',
  conflict: 'The document changed elsewhere. Recover your unsynced draft in VS Code.',
  loadFailed: 'Unable to load this document. Reopen with Text Editor.',
  startFailed: 'MarkFlowy could not start. Reopen with Text Editor.',
}

export const editorNotices: Record<EditorLanguage, typeof en> = {
  en,
  'zh-CN': {
    loading: '正在加载 MarkFlowy…',
    recover: '在 VS Code 中恢复草稿',
    draft: '这次修改可能覆盖原文，已撤回并保留草稿。其他位置仍可编辑。',
    partial: '部分内容仅在源码中完整显示，已按原文保留。其他位置可正常编辑。',
    conflict: '文件已在其他地方修改。请在 VS Code 中恢复未同步的草稿。',
    loadFailed: '加载文档失败，请切换到源码编辑。',
    startFailed: 'MarkFlowy 未能启动，请切换到源码编辑。',
  },
  ja: {
    loading: 'MarkFlowy を読み込んでいます…',
    recover: 'VS Code で下書きを復元',
    draft:
      '元のテキストを上書きするおそれがあるため、編集を取り消して下書きに保存しました。他の箇所は引き続き編集できます。',
    partial:
      'ソースでのみ完全に表示される内容があります。他の箇所を編集しても元の内容は保持されます。',
    conflict: 'ファイルが他の場所で変更されました。VS Code で未同期の下書きを復元してください。',
    loadFailed: '文書を読み込めません。テキスト エディターで開き直してください。',
    startFailed: 'MarkFlowy を起動できません。テキスト エディターで開き直してください。',
  },
  'fr-FR': {
    loading: 'Chargement de MarkFlowy…',
    recover: 'Récupérer le brouillon dans VS Code',
    draft:
      'Cette modification risquait d’écraser le texte source. Elle a été annulée et conservée dans un brouillon. Vous pouvez modifier les autres parties.',
    partial:
      'Certains éléments ne sont entièrement visibles que dans la source. Ils sont conservés pendant vos autres modifications.',
    conflict:
      'Le document a été modifié ailleurs. Récupérez le brouillon non synchronisé dans VS Code.',
    loadFailed: 'Impossible de charger le document. Rouvrez-le dans l’éditeur de texte.',
    startFailed: 'Impossible de démarrer MarkFlowy. Rouvrez le document dans l’éditeur de texte.',
  },
  es: {
    loading: 'Cargando MarkFlowy…',
    recover: 'Recuperar borrador en VS Code',
    draft:
      'Este cambio podía sobrescribir el texto original. Se ha deshecho y guardado como borrador. Puedes seguir editando otras partes.',
    partial:
      'Parte del contenido solo se muestra completo en el código fuente. Se conservará mientras editas otras partes.',
    conflict:
      'El documento se ha modificado en otro lugar. Recupera el borrador sin sincronizar en VS Code.',
    loadFailed: 'No se pudo cargar el documento. Ábrelo de nuevo con el editor de texto.',
    startFailed:
      'No se pudo iniciar MarkFlowy. Vuelve a abrir el documento con el editor de texto.',
  },
  'pt-BR': {
    loading: 'Carregando o MarkFlowy…',
    recover: 'Recuperar rascunho no VS Code',
    draft:
      'Esta edição poderia substituir o texto original. Ela foi desfeita e salva como rascunho. Você pode continuar editando outras partes.',
    partial:
      'Parte do conteúdo só aparece por completo no código-fonte. Ela será preservada enquanto você edita outras partes.',
    conflict:
      'O documento foi alterado em outro lugar. Recupere o rascunho não sincronizado no VS Code.',
    loadFailed: 'Não foi possível carregar o documento. Reabra-o no editor de texto.',
    startFailed: 'Não foi possível iniciar o MarkFlowy. Reabra o documento no editor de texto.',
  },
  ru: {
    loading: 'Загрузка MarkFlowy…',
    recover: 'Восстановить черновик в VS Code',
    draft:
      'Правка могла затереть исходный текст. Она отменена и сохранена в черновике. Другие части документа можно редактировать.',
    partial:
      'Некоторые фрагменты полностью видны только в исходном тексте. При редактировании других частей они сохранятся.',
    conflict:
      'Документ изменён в другом месте. Восстановите несинхронизированный черновик в VS Code.',
    loadFailed: 'Не удалось загрузить документ. Откройте его в текстовом редакторе.',
    startFailed: 'Не удалось запустить MarkFlowy. Откройте документ в текстовом редакторе.',
  },
  vi: {
    loading: 'Đang tải MarkFlowy…',
    recover: 'Khôi phục bản nháp trong VS Code',
    draft:
      'Thay đổi này có thể ghi đè văn bản gốc nên đã được hoàn tác và lưu thành bản nháp. Bạn vẫn có thể sửa các phần khác.',
    partial:
      'Một số nội dung chỉ hiển thị đầy đủ trong mã nguồn và sẽ được giữ nguyên khi bạn sửa các phần khác.',
    conflict: 'Tài liệu đã được sửa ở nơi khác. Hãy khôi phục bản nháp chưa đồng bộ trong VS Code.',
    loadFailed: 'Không thể tải tài liệu. Hãy mở lại bằng trình soạn thảo văn bản.',
    startFailed: 'Không thể khởi động MarkFlowy. Hãy mở lại tài liệu bằng trình soạn thảo văn bản.',
  },
  'ar-EG': {
    loading: 'جارٍ تحميل MarkFlowy…',
    recover: 'استعادة المسودة في VS Code',
    draft:
      'قد يكتب هذا التعديل فوق النص الأصلي، لذا تم التراجع عنه وحفظه كمسودة. يمكنك متابعة تعديل أجزاء أخرى.',
    partial: 'لا يظهر بعض المحتوى بالكامل إلا في المصدر. سيظل محفوظًا أثناء تعديل الأجزاء الأخرى.',
    conflict: 'تم تعديل المستند في مكان آخر. استعد المسودة غير المتزامنة في VS Code.',
    loadFailed: 'تعذّر تحميل المستند. أعد فتحه في محرر النصوص.',
    startFailed: 'تعذّر تشغيل MarkFlowy. أعد فتح المستند في محرر النصوص.',
  },
  tr: {
    loading: 'MarkFlowy yükleniyor…',
    recover: "Taslağı VS Code'da kurtar",
    draft:
      'Bu değişiklik kaynak metnin üzerine yazabileceği için geri alındı ve taslak olarak saklandı. Diğer bölümleri düzenlemeye devam edebilirsin.',
    partial:
      'Bazı içerikler yalnızca kaynak metinde tam olarak görünür. Diğer bölümleri düzenlerken bu içerikler korunur.',
    conflict: "Belge başka bir yerde değişti. Eşitlenmemiş taslağını VS Code'da kurtar.",
    loadFailed: 'Belge yüklenemedi. Metin düzenleyicisinde yeniden aç.',
    startFailed: 'MarkFlowy başlatılamadı. Belgeyi metin düzenleyicisinde yeniden aç.',
  },
}
