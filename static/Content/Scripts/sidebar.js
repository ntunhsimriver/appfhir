//展開 管理的nav
document.addEventListener('DOMContentLoaded', function () {
  // 綁定所有可展開的父層
  document.querySelectorAll('.sidenav-item.has-sub > .sidenav-link.sidenav-toggle')
    .forEach(function (toggle) {
      toggle.addEventListener('click', function (e) {
        e.preventDefault(); // 阻止跳轉
        const li = this.closest('.sidenav-item.has-sub');

        // 如果你希望一次只開一個，打開這段
        // document.querySelectorAll('.sidenav-item.has-sub.open').forEach(function (opened) {
        //   if (opened !== li) opened.classList.remove('open');
        // });

        li.classList.toggle('open');
      });
    });

  // 可選：根據初始 .open 設定 aria（對可近性較友善）
  document.querySelectorAll('.sidenav-item.has-sub').forEach(function (li) {
    const t = li.querySelector(':scope > .sidenav-link.sidenav-toggle');
    if (t) t.setAttribute('aria-expanded', li.classList.contains('open'));
    li.addEventListener('transitionend', function () {
      if (t) t.setAttribute('aria-expanded', li.classList.contains('open'));
    });
  });
});
