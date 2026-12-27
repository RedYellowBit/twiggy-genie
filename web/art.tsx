export function Genie({ size = 46 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M44 5Q43 15 55 18Q75 24 74 45Q71 70 47 70L34 70Q21 70 12 76L15 62Q0 48 9 29Q14 16 28 16Q39 16 44 5"
        fill="#ff6724"
      />
      <path
        d="M17 40Q18 28 33 29H52Q66 30 65 44Q63 57 49 57H32Q16 56 17 40"
        fill="#fff5d8"
      />
      <path
        d="M30 40v5M52 40v5M38 47Q41 51 45 47"
        stroke="#422516"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path d="M65 2l3 8 8 3-8 3-3 8-3-8-8-3 8-3" fill="#ffc130" />
    </svg>
  );
}
export function Plate({ name }: { name: string }) {
  const sweet = /dessert|jamun|brownie|custard|chikki|rasmalai/i.test(name);
  const dosa = /dosa|vada|idli|upma|paratha|pav|puri|bhature|roll/i.test(name);
  const salad = /salad|bowl|sprouts|chaat/i.test(name);
  const rice = /rice|biryani|khichdi|noodle/i.test(name);
  const color = sweet
    ? "#ffdbce"
    : salad
      ? "#dcebbf"
      : rice
        ? "#ffe5a1"
        : dosa
          ? "#f4daaf"
          : "#fbc7a2";
  const rand = (n: number) =>
    Math.abs(Math.sin(n * 245.23 + name.length) * 1583) % 1;
  return (
    <svg
      viewBox="0 0 220 150"
      role="img"
      aria-label="Decorative food illustration"
      style={{ background: color }}
    >
      <path
        d="M-10 40L30 -10M-10 70L60 -10M160 160L230 90M190 160L230 120"
        stroke="#fff"
        opacity=".33"
        strokeWidth="12"
      />
      <g transform="rotate(-18 110 75)">
        <ellipse
          cx="109"
          cy="85"
          rx="76"
          ry="66"
          fill="#9e481d"
          opacity=".22"
        />
        <ellipse
          cx="110"
          cy="74"
          rx="76"
          ry="66"
          fill="#fff9ed"
          stroke="#fff"
          strokeWidth="4"
        />
        <ellipse
          cx="110"
          cy="74"
          rx="66"
          ry="56"
          fill={
            sweet
              ? "#ffc26a"
              : salad
                ? "#729830"
                : rice
                  ? "#ee9d34"
                  : dosa
                    ? "#eedfc5"
                    : "#c74013"
          }
          stroke="#edd6ba"
          strokeWidth="2"
        />
        {Array.from({ length: rice ? 330 : 60 }, (_, i) => {
          const a = rand(i) * 6.28,
            r = Math.sqrt(rand(i + 98));
          const x = 110 + Math.cos(a) * 60 * r,
            y = 74 + Math.sin(a) * 50 * r;
          return (
            <ellipse
              key={i}
              cx={x}
              cy={y}
              rx={rice ? 5 : 4}
              ry={rice ? 1.7 : 3}
              fill={
                rice
                  ? ["#fff4c5", "#ffc436", "#ffdaa1", "#fff8dd", "#db651b"][
                      i % 5
                    ]
                  : salad
                    ? ["#b6ca3f", "#fa572d", "#ffd758"][i % 3]
                    : "#ffa324"
              }
              transform={
                "rotate(" + rand(i + 77) * 180 + " " + x + " " + y + ")"
              }
            />
          );
        })}
        {dosa ? (
          <>
            {[0, 1, 2].map((i) => (
              <g key={i} transform={"translate(0 " + i * 23 + ")"}>
                <rect
                  x="57"
                  y="39"
                  width="108"
                  height="23"
                  rx="10"
                  fill="#b75816"
                />
                <rect
                  x="57"
                  y="36"
                  width="108"
                  height="20"
                  rx="10"
                  fill="#f6a733"
                />
                <path
                  d="M66 43h84"
                  stroke="#ffc959"
                  strokeWidth="5"
                  strokeLinecap="round"
                />
              </g>
            ))}
            <circle cx="145" cy="110" r="22" fill="white" />
            <circle cx="145" cy="110" r="18" fill="#81a745" />
          </>
        ) : (
          Array.from({ length: sweet ? 7 : 9 }, (_, i) => {
            const a = (i * 6.28) / (sweet ? 6 : 8),
              r = i === 0 ? 0 : 1;
            return (
              <g
                key={i}
                transform={
                  "translate(" +
                  (110 + Math.cos(a) * 40 * r) +
                  " " +
                  (74 + Math.sin(a) * 34 * r) +
                  ") rotate(" +
                  i * 50 +
                  ")"
                }
              >
                {sweet ? (
                  <>
                    <circle r="17" fill="#8e330f" />
                    <circle r="14" cx="2" cy="-2" fill="#b6501d" />
                    <path d="M-6 -7l8 -3" stroke="#eda359" strokeWidth="4" />
                  </>
                ) : (
                  <>
                    <rect
                      x="-12"
                      y="-8"
                      width="25"
                      height="22"
                      rx="6"
                      fill="#9b3516"
                    />
                    <rect
                      x="-12"
                      y="-12"
                      width="25"
                      height="20"
                      rx="5"
                      fill={salad ? "#fff1cd" : rice ? "#d37024" : "#ffad48"}
                    />
                    <path d="M-8 -8h14" stroke="#ffdc87" strokeWidth="3" />
                  </>
                )}
              </g>
            );
          })
        )}
        {Array.from({ length: 16 }, (_, i) => (
          <ellipse
            key={i}
            cx="110"
            cy={28 + rand(i) * 42}
            rx={sweet ? 2 : 4}
            ry={sweet ? 5 : 8}
            fill={i % 2 ? "#316434" : "#5e9435"}
            transform={"rotate(" + i * 137 + " 110 74)"}
          />
        ))}
      </g>
    </svg>
  );
}
