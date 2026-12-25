# StudyPilot

A local adaptive planner for study sessions, deadline-based prioritization, flashcards and progress tracking. No API keys or backend. Deploy the project root using GitHub Pages, or run `python -m http.server 8000` and open http://localhost:8000. JavaScript modules require HTTP(S).

The planner allocates remaining topic minutes using deadline, difficulty, mastery and workload pressure. It excludes exam day, respects the daily capacity and recalculates after logged sessions. The planning horizon is a preview; unallocated minutes may need additional days or study time. Flashcards use an SM-2-inspired schedule and adjust topic mastery from self-rated recall. This is rule-based intelligence, not a trained ML model.

PDF/text syllabus import suggests editable lines (not scanned-image OCR). Limits: 80 subjects, 500 topics, 1,500 cards, 10,000 sessions, 15 MiB/100 pages per PDF. Data stays in browser IndexedDB; export backups regularly. PWA requires a compatible browser and initial online loading. PDF.js and required resources are included under their vendor licenses.
