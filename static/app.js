/**
 * BigQuery Release Notes — Client Application
 */
(function () {
    'use strict';

    // ── DOM refs ──────────────────────────────────────────────
    const feedTitleEl       = document.getElementById('feed-title');
    const lastFetchedEl     = document.getElementById('last-fetched');
    const btnRefresh        = document.getElementById('btn-refresh');
    const loadingState      = document.getElementById('loading-state');
    const errorState        = document.getElementById('error-state');
    const errorMessage      = document.getElementById('error-message');
    const emptyState        = document.getElementById('empty-state');
    const updatesContainer  = document.getElementById('updates-container');
    const searchInput       = document.getElementById('search-input');
    const filterChips       = document.querySelectorAll('.filter-chip');

    // Modal
    const tweetModal        = document.getElementById('tweet-modal');
    const tweetTextarea     = document.getElementById('tweet-text');
    const charCountEl       = document.getElementById('char-count');
    const btnPostTweet      = document.getElementById('btn-post-tweet');
    const btnCancelTweet    = document.getElementById('btn-cancel-tweet');
    const modalClose        = document.getElementById('modal-close');

    // ── State ─────────────────────────────────────────────────
    let allUpdates = [];
    let activeFilter = 'all';

    // ── Init ──────────────────────────────────────────────────
    loadReleaseNotes(false);

    btnRefresh.addEventListener('click', () => loadReleaseNotes(true));
    searchInput.addEventListener('input', renderUpdates);

    filterChips.forEach(chip => {
        chip.addEventListener('click', () => {
            filterChips.forEach(c => c.classList.remove('active'));
            chip.classList.add('active');
            activeFilter = chip.dataset.filter;
            renderUpdates();
        });
    });

    // Modal events
    modalClose.addEventListener('click', closeModal);
    btnCancelTweet.addEventListener('click', closeModal);
    tweetModal.addEventListener('click', (e) => {
        if (e.target === tweetModal) closeModal();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !tweetModal.classList.contains('hidden')) closeModal();
    });

    tweetTextarea.addEventListener('input', updateCharCount);

    btnPostTweet.addEventListener('click', () => {
        const text = tweetTextarea.value;
        const url = `https://x.com/intent/tweet?text=${encodeURIComponent(text)}`;
        window.open(url, '_blank', 'noopener,noreferrer,width=600,height=400');
        closeModal();
    });

    // ── Fetch & Render ────────────────────────────────────────
    function loadReleaseNotes(forceRefresh) {
        showLoading(true);
        hideError();

        btnRefresh.classList.add('loading');

        const url = `/api/release-notes${forceRefresh ? '?refresh=true' : ''}`;

        fetch(url)
            .then(res => {
                if (!res.ok) throw new Error(`Server returned ${res.status}`);
                return res.json();
            })
            .then(data => {
                if (data.status === 'error') throw new Error(data.message);

                feedTitleEl.textContent = data.feed_title || 'BigQuery Release Notes';

                if (data.last_fetched) {
                    const d = new Date(data.last_fetched);
                    lastFetchedEl.textContent = `Updated ${formatRelativeTime(d)}`;
                }

                allUpdates = data.updates || [];
                renderUpdates();
                showLoading(false);
            })
            .catch(err => {
                showLoading(false);
                showError(err.message);
            })
            .finally(() => {
                btnRefresh.classList.remove('loading');
            });
    }

    function renderUpdates() {
        const query = searchInput.value.toLowerCase().trim();

        // Filter + search
        const filtered = allUpdates.filter(u => {
            if (activeFilter !== 'all' && u.type !== activeFilter) return false;
            if (query && !u.text_content.toLowerCase().includes(query) && !u.date.toLowerCase().includes(query)) return false;
            return true;
        });

        if (filtered.length === 0 && allUpdates.length > 0) {
            updatesContainer.classList.add('hidden');
            emptyState.classList.remove('hidden');
            return;
        }

        emptyState.classList.add('hidden');
        updatesContainer.classList.remove('hidden');

        // Group by date
        const groups = new Map();
        filtered.forEach(u => {
            if (!groups.has(u.date)) groups.set(u.date, []);
            groups.get(u.date).push(u);
        });

        updatesContainer.innerHTML = '';

        let cardIndex = 0;
        groups.forEach((updates, date) => {
            const groupEl = document.createElement('div');
            groupEl.className = 'date-group';

            groupEl.innerHTML = `
                <div class="date-group-header">
                    <h2>${escapeHtml(date)}</h2>
                    <span class="date-group-count">${updates.length} update${updates.length > 1 ? 's' : ''}</span>
                </div>
            `;

            updates.forEach(update => {
                const card = createUpdateCard(update, cardIndex);
                groupEl.appendChild(card);
                cardIndex++;
            });

            updatesContainer.appendChild(groupEl);
        });
    }

    function createUpdateCard(update, index) {
        const card = document.createElement('div');
        card.className = 'update-card';
        card.dataset.type = update.type;
        card.dataset.id = update.id;
        card.style.animationDelay = `${Math.min(index * 40, 600)}ms`;

        const iconMap = {
            'Feature': '🚀',
            'Issue': '⚠️',
            'Deprecation': '🛑',
            'Changed': '🔄',
            'Note': '📝',
            'Breaking Change': '💥'
        };
        const icon = iconMap[update.type] || '📢';

        card.innerHTML = `
            <div class="update-card-top">
                <span class="update-type-badge" data-type="${escapeAttr(update.type)}">
                    ${icon} ${escapeHtml(update.type)}
                </span>
                <button class="btn-tweet" title="Share on X (Twitter)">
                    <svg viewBox="0 0 24 24"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>
                    Tweet
                </button>
            </div>
            <div class="update-card-body">${update.html_content}</div>
        `;

        // Tweet button handler
        const tweetBtn = card.querySelector('.btn-tweet');
        tweetBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            openTweetModal(update);
        });

        return card;
    }

    // ── Tweet Modal ───────────────────────────────────────────
    function openTweetModal(update) {
        tweetTextarea.value = update.tweet_template;
        updateCharCount();
        tweetModal.classList.remove('hidden');
        tweetTextarea.focus();
        // Select all text for easy editing
        tweetTextarea.select();
    }

    function closeModal() {
        tweetModal.classList.add('hidden');
    }

    function updateCharCount() {
        const len = tweetTextarea.value.length;
        charCountEl.textContent = `${len} / 280`;
        charCountEl.classList.toggle('over-limit', len > 280);
        btnPostTweet.disabled = len > 280 || len === 0;
    }

    // ── UI Helpers ────────────────────────────────────────────
    function showLoading(show) {
        if (show) {
            loadingState.classList.remove('hidden');
            updatesContainer.classList.add('hidden');
            emptyState.classList.add('hidden');
        } else {
            loadingState.classList.add('hidden');
        }
    }

    function showError(msg) {
        errorMessage.textContent = msg || 'Something went wrong.';
        errorState.classList.remove('hidden');
        updatesContainer.classList.add('hidden');
    }

    function hideError() {
        errorState.classList.add('hidden');
    }

    function formatRelativeTime(date) {
        const now = new Date();
        const diffMs = now - date;
        const diffSec = Math.floor(diffMs / 1000);

        if (diffSec < 5)    return 'just now';
        if (diffSec < 60)   return `${diffSec}s ago`;
        if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
        if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
        return date.toLocaleDateString();
    }

    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }

    function escapeAttr(str) {
        return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    // Expose for inline retry button
    window.loadReleaseNotes = loadReleaseNotes;

})();
