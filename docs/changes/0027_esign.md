# 0027_esign: the e-signature engine and the document store

Migration `db/migrations/0027_esign.sql`: the kit's e-signature template as it is (kit 0.1.7 `src/sql/esign.sql.tmpl`). Agreement versions that never change, sign requests by tokenised link, a signature accepted only for the exact text shown (its SHA-256), evidence that is append only, signed copies made by a PDF job, and the document store. Typed or drawn signatures only. Ajar's use of it is in 0028. `pdf-lib` added for the signed copy (loaded only by the tick).
