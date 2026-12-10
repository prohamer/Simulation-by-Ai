(function (global) {
  'use strict';

  const ElectroLab = (global.ElectroLab = global.ElectroLab || {});
  const STORAGE_KEY = 'electroLab_taskRecords_v1';

  // Rod parked at the far left has its tip at x ≈ 158; a sphere at x ≥ 435 is then > 265px away ("far")
  const FAR_CLEAR_X = 435;

  function getSpheres(st) {
    return st.conductors.filter((c) => c.type === 'sphere');
  }

  /* ==================== Template A: Inquiry Step Cards (Cards 1~5, No Faraday Cage) ==================== */

  const INQUIRY_CARDS = [
    {
      id: 'card1',
      scenario: 'friction',
      shortTitle: '卡1 摩擦',
      title: '卡 1：摩擦起電',
      steps: [
        {
          id: '1-1',
          title: '1-1 摩擦前帶電嗎？',
          reset: true,
          todo: '已為你準備好「絲絹」與「玻璃棒」。先觀察畫面上的紅（+）藍（−）粒子與右側統計表，先不要摩擦。',
          q: '摩擦前，玻璃棒和絲絹的總淨電荷各是多少？',
          opts: [
            'A. 都是 0（正負電荷數量相等）',
            'B. 玻璃棒本來就帶正電',
            'C. 絲絹本來就帶負電'
          ],
          ans: 0,
          hint: '觀察右側「電荷統計與守恆」表格，看看玻璃棒和絲絹的 + 與 − 數量是否一樣。',
          ex: '中性物體並非「沒有電荷」，而是正電荷（質子）與負電荷（電子）數量相等。<br><strong>再試試：</strong>點右上角切換「巨觀淨電荷視圖」，比較中性的畫面差異。',
          chk: []
        },
        {
          id: '1-2',
          title: '1-2 誰跑到誰身上？',
          reset: false,
          todo: '選好預測後，拖曳「絲絹」在「玻璃棒」上來回摩擦，仔細觀察藍色 e⁻ 飛向哪裡。',
          q: '絲絹摩擦玻璃棒時，實際移動的是哪一種粒子？',
          opts: [
            'A. 正電荷（質子）移到玻璃棒',
            'B. 自由電子由玻璃棒移到絲絹',
            'C. 兩者互相交換正負電荷'
          ],
          ans: 1,
          hint: '用手指或滑鼠把絲絹拖到玻璃棒身上來回摩擦數次，觀察藍色負電粒子飛行的方向。',
          ex: '質子固定在原子核內不動，只有電子會因不同材質的束縛力差異而轉移；且系統總電荷維持 0（電荷守恆）。',
          chk: [
            {
              id: 'rubbed',
              label: '摩擦使玻璃棒 Q ≥ +4 且絲絹 Q ≤ -4',
              test: (st) => {
                const rod = ElectroLab.physics.getActiveRod();
                return !!rod && rod.charge >= 4 && st.cloth.charge <= -4;
              }
            },
            {
              id: 'conserved',
              label: '確認玻璃棒與絲絹總電荷維持為 0',
              test: (st) => {
                const rod = ElectroLab.physics.getActiveRod();
                return !!rod && rod.charge >= 4 && rod.charge + st.cloth.charge === 0;
              }
            }
          ]
        },
        {
          id: '1-3',
          title: '1-3 換成毛皮＋塑膠棒呢？',
          reset: false,
          todo: '選好預測後，在右側切換材質為「毛皮＋塑膠棒」，再拖曳毛皮在塑膠棒上來回摩擦。',
          q: '改用毛皮摩擦塑膠棒後，塑膠棒會帶什麼電？',
          opts: [
            'A. 跟玻璃棒一樣帶正電',
            'B. 帶負電（電子由毛皮移到塑膠棒）',
            'C. 兩種都是絕緣體，不會起電'
          ],
          ans: 1,
          hint: '先點右側「毛皮 + 塑膠棒」，再把毛皮拖到塑膠棒上來回摩擦。',
          ex: '塑膠棒對電子的吸引力大於毛皮，因此電子由毛皮轉移至塑膠棒，使塑膠棒帶負電、毛皮帶正電。',
          chk: [
            {
              id: 'switchFur',
              label: '切換為「毛皮 + 塑膠棒」材質組',
              test: (st, vis) => st.frictionPair === 'fur-plastic' || vis.switchedFur
            },
            {
              id: 'rubPlastic',
              label: '摩擦使塑膠棒帶負電（Q ≤ -4）',
              test: (st) => {
                const rod = ElectroLab.physics.getActiveRod();
                return st.frictionPair === 'fur-plastic' && !!rod && rod.charge <= -4;
              }
            }
          ]
        },
        {
          id: '1-4',
          title: '1-4 怎麼證明棒子帶電？',
          reset: false,
          todo: '選好預測後，將起電後的棒子拖到右側「金箔驗電器」頂端附近（不接觸），觀察金箔變化。',
          q: '帶電棒靠近中性驗電器頂端時，兩片金箔會怎麼變化？',
          opts: [
            'A. 保持閉合不動',
            'B. 因帶同性電互相排斥而張開',
            'C. 互相吸引貼得更緊'
          ],
          ans: 1,
          hint: '先確認棒子已摩擦帶電（|Q| ≥ 4），再拖曳棒子靠近右側驗電器頂端的金屬圓盤。',
          ex: '帶電棒靠近驗電器時，會使兩片金箔感應出同性電而互相排斥張開，這正是驗電器檢驗帶電的原理！',
          chk: [
            {
              id: 'openLeaf',
              label: '將帶電棒移近驗電器，使金箔張角 ≥ 12°',
              test: (st) => {
                const scope = st.conductors.find((c) => c.type === 'electroscope');
                const rod = ElectroLab.physics.getActiveRod();
                if (!scope || !rod || rod.charge === 0) return false;
                return (scope.leafAngle * 180) / Math.PI >= 12;
              }
            }
          ]
        }
      ]
    },
    {
      id: 'card2',
      scenario: 'induction',
      shortTitle: '卡2 感應',
      title: '卡 2：靜電感應',
      steps: [
        {
          id: '2-1',
          title: '2-1 靠近會發生什麼事？',
          reset: true,
          lockContact: true,
          todo: '已為你準備好帶正電玻璃棒（+8）與中性金屬球 A。選好預測後，把玻璃棒拖近金屬球左側（不接觸）。',
          q: '帶正電玻璃棒靠近中性金屬球時，球內哪一種粒子會往左移動？',
          opts: [
            'A. 正電荷被推向右側，電子不動',
            'B. 自由電子被吸引向左側，正電荷不動',
            'C. 正負電荷同時向相反方向移動'
          ],
          ans: 1,
          hint: '拖曳玻璃棒靠近金屬球 A 左側，觀察藍色電子與紅色質子的位置變化。',
          ex: '金屬導體內正電荷（原子核）固定不動，只有自由電子可移動；近端因電子聚集顯負電，遠端因缺少電子顯正電。',
          chk: [
            {
              id: 'nearPolarize',
              label: '將帶正電棒移近金屬球，使自由電子明顯左移',
              test: (st) => {
                const rod = ElectroLab.physics.getActiveRod();
                const s0 = getSpheres(st)[0];
                if (!rod || !s0) return false;
                const tip = ElectroLab.physics.getRodTip(rod);
                return Math.hypot(tip.x - s0.x, tip.y - s0.y) < 205 && s0.polarizationX <= -0.14;
              }
            }
          ]
        },
        {
          id: '2-2',
          title: '2-2 球現在有帶淨電荷嗎？',
          reset: false,
          lockContact: true,
          hideChargeTable: true,
          todo: '保持玻璃棒在金屬球旁（感應中），先預測金屬球 A 的總淨電荷，再點右上角切換「巨觀淨電荷視圖」觀察。',
          q: '靜電感應發生時，金屬球 A 的「總淨電荷 Q」是多少？',
          opts: [
            'A. 變成負電',
            'B. 變成正電',
            'C. 仍為 0（電中性）'
          ],
          ans: 2,
          hint: '想想看：靜電感應過程中有任何電子進出金屬球嗎？切「巨觀淨電荷視圖」看看兩端符號數量。',
          ex: '靜電感應只是導體內部自由電子重新分布，沒有電子進出，因此金屬球的總淨電荷依然是 0。',
          chk: [
            {
              id: 'toggleMacro',
              label: '在感應狀態下切換「巨觀淨電荷視圖」對照',
              test: (st, vis) => vis.toggledMacro || st.viewMode === 'macro'
            }
          ]
        },
        {
          id: '2-3',
          title: '2-3 移開後會留住電嗎？',
          reset: false,
          lockContact: true,
          todo: '選好預測後，把玻璃棒拖回最左側遠處並放開，觀察自由電子的分布變化。',
          q: '把帶電棒移回遠處後，金屬球 A 會變成什麼狀態？',
          opts: [
            'A. 保持左負右正的分離狀態',
            'B. 自由電子恢復均勻分布，回到電中性',
            'C. 整顆變成帶負電'
          ],
          ans: 1,
          hint: '將玻璃棒往左拉到遠離金屬球的位置後放開手，等待電子恢復平衡。',
          ex: '靜電感應是暫時現象，外部電場消失後自由電子在斥力下恢復均勻分布。<br><strong>再試試：</strong>將棒子切換為「負電塑膠棒」再靠近一次，觀察電子改往哪一端聚集！',
          chk: [
            {
              id: 'movedAway',
              label: '曾靠近感應，再將帶電棒移回遠處（電子恢復均勻）',
              test: (st, vis) => {
                const rod = ElectroLab.physics.getActiveRod();
                const s0 = getSpheres(st)[0];
                if (!rod || !s0) return false;
                const tip = ElectroLab.physics.getRodTip(rod);
                return vis.hadNearIn23 && Math.hypot(tip.x - s0.x, tip.y - s0.y) > 265 && Math.abs(s0.polarizationX) < 0.14;
              }
            }
          ]
        }
      ]
    },
    {
      id: 'card3',
      scenario: 'grounding',
      shortTitle: '卡3 接地',
      title: '卡 3：感應起電－接地法',
      steps: [
        {
          id: '3-1',
          title: '3-1 接地時電子往哪流？',
          reset: true,
          lockContact: true,
          todo: '選好預測後，把 `+8` 玻璃棒拖近金屬球 A，再從右下角「⏚ 接地座」拖線（或開拉導線）接到金屬球 A 上。',
          q: '帶正電棒在旁時將金屬球接地，大地與球之間的電子流向是？',
          opts: [
            'A. 球內正電荷流向大地',
            'B. 大地的自由電子流入金屬球',
            'C. 金屬球的自由電子流向大地'
          ],
          ans: 1,
          hint: '先拉近玻璃棒，再從右下角綠色「⏚ 接地座」拖線到金屬球上，觀察導線上的藍色電子箭頭。',
          ex: '正電棒造成周圍高電位，大地的自由電子流入金屬球中和遠端正電，使金屬球獲得多餘電子而帶負電。',
          chk: [
            {
              id: 'groundFlowIn',
              label: '玻璃棒靠近並接地，使金屬球 Q ≤ -3',
              test: (st) => {
                const s0 = getSpheres(st)[0];
                return !!s0 && ElectroLab.physics.isConductorGrounded(s0, st.wires) && ElectroLab.physics.getCharge(s0) <= -3;
              }
            }
          ]
        },
        {
          id: '3-2',
          title: '3-2 順序顛倒會怎樣？',
          reset: false,
          lockContact: true,
          todo: '【刻意體驗常見錯誤】先不要拔掉接地線！選好預測後，直接把玻璃棒往左拉回遠處，觀察電子怎麼跑。',
          q: '如果「還沒斷開接地」就先把玻璃棒移開，金屬球最後會？',
          opts: [
            'A. 依然保持帶負電',
            'B. 電子流回大地，恢復電中性（Q=0）',
            'C. 變成帶正電'
          ],
          ans: 1,
          hint: '保持接地線連著，直接把玻璃棒拖到最左側遠處放開。',
          ex: '只要還連著大地，外部電場消失後多餘電子就會流回大地！因此感應起電<strong>必須先斷開接地，再移開帶電棒</strong>。',
          chk: [
            {
              id: 'wrongOrderSeen',
              label: '保持接地移遠玻璃棒，觀察金屬球回到 Q = 0',
              test: (st, vis) => {
                const s0 = getSpheres(st)[0];
                const rod = ElectroLab.physics.getActiveRod();
                if (!s0 || !rod) return false;
                const tip = ElectroLab.physics.getRodTip(rod);
                return (
                  vis.hadGroundedNeg &&
                  ElectroLab.physics.isConductorGrounded(s0, st.wires) &&
                  Math.hypot(tip.x - s0.x, tip.y - s0.y) > 265 &&
                  Math.abs(ElectroLab.physics.getCharge(s0)) < 0.05
                );
              }
            }
          ]
        },
        {
          id: '3-3',
          title: '3-3 正確順序完成起電',
          reset: true,
          lockContact: true,
          todo: '選好預測後，依序完成：①玻璃棒靠近球 A → ②拉接地線 → ③點導線 ✕ 斷開接地 → ④移開玻璃棒。',
          q: '依正確順序完成感應起電後，金屬球帶的電性與帶電棒的關係是？',
          opts: [
            'A. 同性電',
            'B. 異性電',
            'C. 電中性'
          ],
          ans: 1,
          hint: '順序：靠近 → 接地達平衡 → 先點導線 ✕ 拔線 → 最後移遠玻璃棒。',
          ex: '感應起電不接觸帶電體，最後會使導體帶上與帶電體<strong>異性</strong>的淨電荷！',
          chk: [
            {
              id: 'chargedProperly',
              label: '先斷開接地再移遠玻璃棒，使金屬球維持 Q ≤ -3',
              test: (st) => {
                const s0 = getSpheres(st)[0];
                const rod = ElectroLab.physics.getActiveRod();
                if (!s0 || !rod) return false;
                const tip = ElectroLab.physics.getRodTip(rod);
                return (
                  !ElectroLab.physics.isConductorGrounded(s0, st.wires) &&
                  Math.hypot(tip.x - s0.x, tip.y - s0.y) > 265 &&
                  ElectroLab.physics.getCharge(s0) <= -3
                );
              }
            }
          ]
        },
        {
          id: '3-4',
          title: '3-4 接在近端結果一樣嗎？',
          reset: true,
          lockContact: true,
          todo: '選好預測後，拉近 `+8` 棒，刻意把接地線接在金屬球 A 的「左半邊（近端）」，再斷開接地並移開棒子！',
          q: '如果改把接地線接在靠近玻璃棒的「左端（近端）」，最後金屬球會帶什麼電？',
          opts: [
            'A. 改帶正電（近端負電流走）',
            'B. 一樣帶負電（與接哪一端無關）',
            'C. 無法起電'
          ],
          ans: 1,
          hint: '從接地座拉線（或開拉導線）刻意點在金屬球的左側，完成後斷線並移開玻璃棒。',
          ex: '整個金屬導體是等電位體，電子依整體電位進出大地，<strong>不論接地線接在近端或遠端，起電結果完全相同</strong>！',
          chk: [
            {
              id: 'nearGrounded',
              label: '將接地線接在金屬球左半邊（近端）並完成負電起電',
              test: (st) => {
                const s0 = getSpheres(st)[0];
                const rod = ElectroLab.physics.getActiveRod();
                if (!s0 || !rod) return false;
                const tip = ElectroLab.physics.getRodTip(rod);
                return (
                  st.guide.groundedNearSide &&
                  !ElectroLab.physics.isConductorGrounded(s0, st.wires) &&
                  Math.hypot(tip.x - s0.x, tip.y - s0.y) > 265 &&
                  ElectroLab.physics.getCharge(s0) <= -3
                );
              }
            }
          ]
        }
      ]
    },
    {
      id: 'card4',
      scenario: 'contact',
      shortTitle: '卡4 接觸',
      title: '卡 4：接觸起電',
      steps: [
        {
          id: '4-1',
          title: '4-1 碰觸瞬間誰在移動？',
          reset: true,
          todo: '選好預測後，拖曳 `+8` 玻璃棒直接「碰觸」金屬球 A，等電子轉移後再拉開。',
          q: '帶正電棒直接碰觸中性金屬球時，實際轉移的是？',
          opts: [
            'A. 棒上的正電荷跑到金屬球上',
            'B. 金屬球的自由電子流向帶正電棒',
            'C. 棒上的自由電子跑到金屬球上'
          ],
          ans: 1,
          hint: '把玻璃棒直接拖到金屬球 A 上碰觸，注意藍色電子箭頭的方向。',
          ex: '接觸起電同樣只有自由電子移動：金屬球失去電子給正電棒，因此兩者分開後帶<strong>同性電（正電）</strong>。',
          chk: [
            {
              id: 'contactTransfer',
              label: '碰觸金屬球並拉開，使金屬球帶正電（Q ≥ +2）',
              test: (st) => {
                const s0 = getSpheres(st)[0];
                const rod = ElectroLab.physics.getActiveRod();
                if (!s0 || !rod) return false;
                return (
                  st.guide.hadContactTransfer &&
                  !ElectroLab.physics.isRodTouchingConductor(rod, s0) &&
                  ElectroLab.physics.getCharge(s0) >= 2
                );
              }
            }
          ]
        },
        {
          id: '4-2',
          title: '4-2 總電荷有變少嗎？',
          reset: false,
          hideChargeTable: true,
          todo: '回想剛才接觸前後的電量變化，先預測總電荷是否改變，再看結果核對統計表。',
          q: '分開後，玻璃棒與金屬球的「淨電荷總和」與接觸前相比？',
          opts: [
            'A. 變多（兩者都帶電了）',
            'B. 變少（部分電荷中和消失）',
            'C. 完全不變（總電荷守恆）'
          ],
          ans: 2,
          hint: '電子只是從球轉移到棒上，系統內的總電子與總質子數並沒有增加或減少。',
          ex: '接觸起電是電荷的重新分配，系統總電荷嚴格守恆（+8 = +4 + +4）。<br><strong>再試試：</strong>按「毛皮重新摩擦」換負電塑膠棒再試一次！',
          chk: []
        }
      ]
    },
    {
      id: 'card5',
      scenario: 'induction',
      shortTitle: '卡5 導絕',
      title: '卡 5：導體 vs 絕緣體',
      steps: [
        {
          id: '5-1',
          title: '5-1 絕緣棒接地會全沒電嗎？',
          reset: true,
          todo: '選好預測後，從右下角「⏚ 接地座」拉一條接地線直接接到「玻璃棒（絕緣體）」的右端，觀察電量變化。',
          q: '將帶正電的「玻璃棒（絕緣體）」右端接地，會發生什麼事？',
          opts: [
            'A. 整支玻璃棒瞬間放電歸零',
            'B. 只有接地接觸點附近局部中和，其餘部位仍帶電',
            'C. 完全不會有任何電子移動'
          ],
          ans: 1,
          hint: '從右下角「⏚ 接地座」拖線（或開拉導線）直接接到玻璃棒右端，觀察棒上的 + 號與 Q 值。',
          ex: '絕緣體內電荷被束縛在原處無法自由流動，因此只有接觸點附近的局部電荷被中和，其餘部位仍保持帶電！',
          chk: [
            {
              id: 'insulatorPartial',
              label: '將玻璃棒接地，觀察其局部放電（0 < Q < 8）',
              test: (st) => {
                const rod = ElectroLab.physics.getActiveRod();
                return (
                  !!rod &&
                  !rod.isConductor &&
                  ElectroLab.physics.isConductorGrounded(rod, st.wires) &&
                  rod.charge > 0 &&
                  rod.charge < 8
                );
              }
            }
          ]
        },
        {
          id: '5-2',
          title: '5-2 換成金屬棒接地呢？',
          reset: true,
          todo: '選好預測後，在右側將棒體切換為「金屬棒（導體）」，再拉一條接地線接到金屬棒任意處！',
          q: '換成帶電的「金屬棒（導體）」並將任一點接地，會發生什麼事？',
          opts: [
            'A. 跟玻璃棒一樣只局部放電',
            'B. 自由電子暢通流動，整支金屬棒迅速放電歸零',
            'C. 只有握柄端會放電'
          ],
          ans: 1,
          hint: '點右側「金屬棒（導體）」，再從接地座拉線接到金屬棒上，等待 1 秒觀察電量。',
          ex: '金屬導體內自由電子可在整支棒內暢通流動，因此任一點接地都會讓整支金屬棒迅速放電歸零！',
          chk: [
            {
              id: 'metalFullZero',
              label: '切換為金屬棒並接地，觀察其整支放電歸零（Q = 0）',
              test: (st) => {
                const rod = ElectroLab.physics.getActiveRod();
                return (
                  !!rod &&
                  rod.isConductor &&
                  ElectroLab.physics.isConductorGrounded(rod, st.wires) &&
                  rod.charge === 0
                );
              }
            }
          ]
        }
      ]
    }
  ];

  /* ==================== Template B: Challenge Task Cards (B1~B5, No Faraday Cage) ==================== */

  const CHALLENGE_CARDS = [
    {
      id: 'B1',
      scenario: 'two-spheres',
      shortTitle: 'B1 雙球',
      title: 'B1 雙球感應起電',
      lockContact: true,
      goal: '利用「雙球法」讓金屬球 A 帶負電（Q ≤ -3）、金屬球 B 帶等量正電，且最後玻璃棒須移回遠處。',
      hints: [
        '概念提示：要鎖住兩球相反的電荷，應該在移開帶電棒之前還是之後分開兩球？',
        '操作提示：讓 A、B 緊靠 → 靠近 +8 玻璃棒 → 先按「分開兩球」→ 再把玻璃棒移回最左側遠處。'
      ],
      setup: (st, data) => {
        ElectroLab.physics.loadScenario('two-spheres');
        data.ok = false;
      },
      check: (st) => {
        const spheres = getSpheres(st);
        const sA = spheres[0];
        const sB = spheres[1];
        const rod = ElectroLab.physics.getActiveRod();
        if (!sA || !sB || !rod) return false;
        const connected = ElectroLab.physics.areConductorsConnected(sA, sB, st.wires);
        const tip = ElectroLab.physics.getRodTip(rod);
        const far = Math.hypot(tip.x - sA.x, tip.y - sA.y) > 265;
        const qA = ElectroLab.physics.getCharge(sA);
        const qB = ElectroLab.physics.getCharge(sB);
        return !connected && far && qA <= -3 && Math.abs(qB + qA) < 0.15;
      },
      feedback: (st) => {
        const spheres = getSpheres(st);
        const sA = spheres[0];
        const sB = spheres[1];
        const rod = ElectroLab.physics.getActiveRod();
        if (!sA || !sB || !rod) return '';
        const qA = ElectroLab.physics.getCharge(sA);
        const connected = ElectroLab.physics.areConductorsConnected(sA, sB, st.wires);
        const tip = ElectroLab.physics.getRodTip(rod);
        const far = Math.hypot(tip.x - sA.x, tip.y - sA.y) > 265;
        if (!connected && qA <= -3 && !far) return '兩球已鎖住電荷，請再把帶電棒移到更遠處（也可以往左上角拖）！';
        if (connected && far && qA === 0) return '兩球還沒分開就移開帶電棒，電子又均勻回流了！';
        return '';
      },
      quiz: {
        q: '【結論複選】關於雙球感應起電，下列哪些正確？',
        opts: [
          'A. 過程中有正電荷從 A 球跑到 B 球',
          'B. 兩球最後帶等量異性電',
          'C. 必須在移開帶電棒「前」先分開兩球',
          'D. 兩球淨電荷總和維持為 0'
        ],
        ans: [1, 2, 3]
      },
      explain: '雙球感應起電只靠自由電子跨球移動，在帶電棒尚未移開前先分開兩球，即可鎖住等量異性電且總電荷守恆！'
    },
    {
      id: 'B2',
      scenario: 'grounding',
      shortTitle: 'B2 正電',
      title: 'B2 指定正電感應起電',
      lockContact: true,
      goal: '不允許接觸傳導，請用「接地法」讓中性金屬球 A 最終帶上正電（Q ≥ +4），並移除接地線與移開帶電棒。',
      hints: [
        '概念提示：感應起電會得到與帶電體「異性」的電，想讓球帶正電該選哪種帶電棒？',
        '操作提示：右側切換「負電 (−)」塑膠棒 → 靠近球 A → 拉接地線 → 點導線 ✕ 拔線 → 移遠塑膠棒。'
      ],
      setup: () => {
        ElectroLab.physics.loadScenario('grounding');
      },
      check: (st) => {
        const s0 = getSpheres(st)[0];
        const rod = ElectroLab.physics.getActiveRod();
        if (!s0 || !rod) return false;
        const tip = ElectroLab.physics.getRodTip(rod);
        return (
          !ElectroLab.physics.isConductorGrounded(s0, st.wires) &&
          Math.hypot(tip.x - s0.x, tip.y - s0.y) > 265 &&
          ElectroLab.physics.getCharge(s0) >= 4
        );
      },
      feedback: (st) => {
        const s0 = getSpheres(st)[0];
        const rod = ElectroLab.physics.getActiveRod();
        if (!s0 || !rod) return '';
        const q = ElectroLab.physics.getCharge(s0);
        if (q < 0) return '金屬球目前帶負電喔！想讓它帶正電，想想帶電棒應該換成正電還是負電？';
        if (q >= 4 && ElectroLab.physics.isConductorGrounded(s0, st.wires)) return '已感應出正電！記得先點導線 ✕ 斷開接地，再移開棒子。';
        return '';
      },
      quiz: {
        q: '【結論複選】想用接地法讓金屬球最後帶「正電」，下列哪些正確？',
        opts: [
          'A. 應使用帶負電的帶電體靠近',
          'B. 接地線必須接在遠端，接近端會失敗',
          'C. 接地時自由電子由金屬球流向大地',
          'D. 應先移開帶電體，再斷開接地'
        ],
        ans: [0, 2]
      },
      explain: '以帶負電塑膠棒靠近並接地，金屬球的自由電子會被排斥流向大地；先拔線再移開棒子，球即帶正電！'
    },
    {
      id: 'B3',
      scenario: 'two-spheres',
      shortTitle: 'B3 導線',
      title: 'B3 遠距導線感應起電',
      lockContact: true,
      goal: '兩顆分開的金屬球 A、B 不可直接碰觸，請用「🔌 拉導線」連通兩球完成感應起電，最後拔線並移開棒子使 |Q_A| ≥ 2 且 Q_A + Q_B = 0。',
      hints: [
        '概念提示：兩球不直接碰觸，要如何讓自由電子在兩球之間流通？',
        '操作提示：按「🔌 拉導線」連接 A、B → 靠近帶電棒 → 點導線 ✕ 斷開 → 移開帶電棒。'
      ],
      setup: (st) => {
        ElectroLab.physics.loadScenario('two-spheres');
        if (st.conductors[0] && st.conductors[1]) {
          // Leave room on the left so the rod can really be moved > 265px away (iPad width ≈ 830px)
          st.conductors[0].x = Math.min(st.width - 110 - 205, Math.max(st.width * 0.42, FAR_CLEAR_X));
          st.conductors[1].x = Math.min(st.width - 110, st.conductors[0].x + 205);
        }
      },
      check: (st, data, vis) => {
        const spheres = getSpheres(st);
        const sA = spheres[0];
        const sB = spheres[1];
        const rod = ElectroLab.physics.getActiveRod();
        if (!sA || !sB || !rod) return false;
        const touching = ElectroLab.physics.areConductorsTouching(sA, sB);
        const wired = !!ElectroLab.physics.getConnectingWire(sA.id, sB.id, st.wires);
        const tip = ElectroLab.physics.getRodTip(rod);
        const far = Math.hypot(tip.x - sA.x, tip.y - sA.y) > 265;
        const qA = ElectroLab.physics.getCharge(sA);
        const qB = ElectroLab.physics.getCharge(sB);
        return vis.usedWireBetweenAB && !touching && !wired && far && Math.abs(qA) >= 2 && Math.abs(qA + qB) < 0.15;
      },
      feedback: (st, data, vis) => {
        const spheres = getSpheres(st);
        const sA = spheres[0];
        const sB = spheres[1];
        if (sA && sB && ElectroLab.physics.areConductorsTouching(sA, sB)) {
          return '這題不能讓兩球直接相碰，請改用「🔌 拉導線」連接兩球！';
        }
        if (vis.usedWireBetweenAB && st.wires.length > 0 && Math.abs(ElectroLab.physics.getCharge(sA)) >= 2) {
          return '電子已跨線轉移！請先點導線 ✕ 斷開連線，再移開帶電棒。';
        }
        const rod = ElectroLab.physics.getActiveRod();
        if (sA && rod && vis.usedWireBetweenAB && st.wires.length === 0 && Math.abs(ElectroLab.physics.getCharge(sA)) >= 2) {
          const tip = ElectroLab.physics.getRodTip(rod);
          if (Math.hypot(tip.x - sA.x, tip.y - sA.y) <= 265) return '電荷已鎖住！請把帶電棒移到更遠處（也可以往左上角拖）。';
        }
        return '';
      },
      quiz: {
        q: '【結論複選】以導線連接兩顆分開的金屬球進行感應起電，下列哪些正確？',
        opts: [
          'A. 導線扮演讓自由電子流通的橋梁',
          'B. 只有兩球直接相碰才能感應起電',
          'C. 斷開導線等同於「分開兩球」',
          'D. 兩球最終仍帶等量異性電',
          'E. 導線連通時，靠近帶電棒的球會帶與棒同性的電'
        ],
        ans: [0, 2, 3]
      },
      explain: '金屬導線能讓遠距的兩顆金屬球連通成單一導體，斷開導線就能鎖住兩球相反的淨電荷！'
    },
    {
      id: 'B4',
      scenario: 'contact',
      shortTitle: 'B4 同性',
      title: 'B4 讓球帶與棒「同性」的電',
      lockContact: false,
      goal: '系統隨機給予 +8 玻璃棒或 -8 塑膠棒，請使金屬球 A 帶上與該棒「同性電（|Q| ≥ 3）」並拉開，且系統總電荷守恆。',
      hints: [
        '概念提示：哪一種起電方法會讓導體帶上與帶電體「同性」的電？',
        '操作提示：直接拖曳帶電棒碰觸金屬球 A，等電子轉移後再把棒子拉開。'
      ],
      setup: (st, data) => {
        ElectroLab.physics.loadScenario('contact');
        const pol = Math.random() < 0.5 ? 1 : -1;
        data.pol = pol;
        const rod = ElectroLab.physics.getActiveRod();
        if (rod) {
          ElectroLab.physics.setRodPolarity(rod, pol);
          ElectroLab.physics.setRodStrength(rod, 8);
        }
      },
      check: (st, data) => {
        const s0 = getSpheres(st)[0];
        const rod = ElectroLab.physics.getActiveRod();
        if (!s0 || !rod) return false;
        const qA = ElectroLab.physics.getCharge(s0);
        const qR = ElectroLab.physics.getCharge(rod);
        return (
          !ElectroLab.physics.isRodTouchingConductor(rod, s0) &&
          st.wires.length === 0 &&
          Math.sign(qA) === data.pol &&
          Math.abs(qA) >= 3 &&
          Math.abs(qA + qR - data.pol * 8) < 0.15
        );
      },
      feedback: (st, data) => {
        const s0 = getSpheres(st)[0];
        const rod = ElectroLab.physics.getActiveRod();
        if (!s0 || !rod) return '';
        if (ElectroLab.physics.isRodTouchingConductor(rod, s0) && Math.abs(ElectroLab.physics.getCharge(s0)) >= 3) {
          return '電荷已轉移！請將帶電棒與金屬球分開。';
        }
        return '';
      },
      quiz: {
        q: '【結論複選】關於接觸起電，下列哪些正確？',
        opts: [
          'A. 帶正電棒接觸時，是正電荷流向金屬球',
          'B. 導體與帶電體分開後帶同性電',
          'C. 實際移動的粒子都是自由電子',
          'D. 接觸後兩者的淨電荷總和變少，部分電荷消失了'
        ],
        ans: [1, 2]
      },
      explain: '接觸起電會使導體與帶電體分開後帶上同性電，且不論帶正電或負電，實際轉移的都是自由電子！'
    },
    {
      id: 'B5',
      scenario: 'induction',
      shortTitle: 'B5 導絕',
      title: 'B5 導體與絕緣體放電大對決',
      lockContact: true,
      goal: '畫布上有 +8 玻璃棒與 +8 金屬棒，請分別接上接地線，使「金屬棒歸零（Q=0）」且「玻璃棒仍保留部分正電（0 < Q < 8）」。',
      hints: [
        '概念提示：導體接地會整支迅速放電，絕緣體接地只中和接觸點局部電荷。',
        '操作提示：從右下角「⏚ 接地座」拉一條線到玻璃棒一端，再拉一條線到金屬棒上，等待平衡即可！'
      ],
      setup: (st) => {
        ElectroLab.physics.loadScenario('induction');
        // Only the two rods matter here; keep them far apart (> induction range), otherwise the
        // grounded metal rod is (correctly!) charged by induction from the glass rod and never reaches 0.
        st.conductors = [];
        st.selectedId = null;
        const glassRod = ElectroLab.physics.getActiveRod();
        if (glassRod) {
          glassRod.x = Math.max(150, st.width * 0.25);
          glassRod.y = 110;
        }
        const metalRod = ElectroLab.physics.createRod(Math.min(st.width - 110, Math.max(st.width * 0.62, 330)), st.benchY - 80, {
          material: 'metal',
          polarity: 1,
          strength: 8,
          charge: 8
        });
        st.rods.push(metalRod);
        ElectroLab.physics.refreshAllRodNames();
      },
      check: (st) => {
        const glass = st.rods.find((r) => !r.isConductor);
        const metal = st.rods.find((r) => r.isConductor);
        if (!glass || !metal) return false;
        const gGnd = ElectroLab.physics.isConductorGrounded(glass, st.wires);
        const mGnd = ElectroLab.physics.isConductorGrounded(metal, st.wires);
        return gGnd && mGnd && metal.charge === 0 && glass.charge > 0 && glass.charge < 8;
      },
      feedback: (st) => {
        const glass = st.rods.find((r) => !r.isConductor);
        const metal = st.rods.find((r) => r.isConductor);
        if (!glass || !metal) return '';
        const gGnd = ElectroLab.physics.isConductorGrounded(glass, st.wires);
        const mGnd = ElectroLab.physics.isConductorGrounded(metal, st.wires);
        if (gGnd && !mGnd) return '玻璃棒已局部放電，請再拉一條接地線接到「金屬棒」上！';
        if (mGnd && metal.charge !== 0) {
          return '金屬棒接地了卻沒有歸零？它離帶電的玻璃棒太近，被感應帶電了！把兩支棒子拉開一點再觀察。';
        }
        if (!gGnd && mGnd) return '金屬棒已整支歸零，請再拉一條接地線接到「玻璃棒」一端！';
        return '';
      },
      quiz: {
        q: '【結論複選】比較金屬導體與絕緣體接地後的差異，下列哪些正確？',
        opts: [
          'A. 金屬棒自由電子可自由移動，任一點接地會整支中和',
          'B. 只要接上接地線，所有帶電體都會立刻歸零',
          'C. 帶正電玻璃棒接地處，是電子從玻璃棒流向大地',
          'D. 玻璃棒為絕緣體，僅接觸點附近局部電荷中和'
        ],
        ans: [0, 3]
      },
      explain: '導體與絕緣體的本質差異在於自由電子能否移動：金屬棒接地全體中和，絕緣玻璃棒只中和局部接點！'
    }
  ];

  /* ==================== Persistent Store & Utilities ==================== */

  function nowTimestamp() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return (
      d.getFullYear() + '/' + p(d.getMonth() + 1) + '/' + p(d.getDate()) +
      ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds())
    );
  }

  function formatDuration(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m > 0 ? m + ' 分 ' + r + ' 秒' : r + ' 秒';
  }

  function makeOwnerKey(prof) {
    const c = (prof.cls || '').trim();
    const s = (prof.seat || '').trim();
    const n = (prof.name || '').trim();
    if (!c && !s && !n) return '';
    return c + '|' + s + '|' + n;
  }

  function fnvHashHex(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).toUpperCase().padStart(8, '0');
  }

  function toBase64Url(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(b64) {
    let s = b64.replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    const bin = atob(s);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return {
            profile: parsed.profile || { cls: '', seat: '', name: '' },
            records: Array.isArray(parsed.records) ? parsed.records : [],
            learnSecByOwner: parsed.learnSecByOwner || {}
          };
        }
      }
    } catch (_) {}
    return { profile: { cls: '', seat: '', name: '' }, records: [], learnSecByOwner: {} };
  }

  function saveStore(store) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (_) {}
  }

  /* ==================== Runtime State ==================== */

  const store = loadStore();

  const runtime = {
    collapsed: true,
    mode: 'inquiry', // 'inquiry' | 'challenge'
    cardIdx: 0,
    stepIdx: 0,
    chalIdx: 0,

    // Inquiry step state
    selectedOpt: null,
    attemptsThisStep: 0,
    stepPassed: false,
    hintShown: false,
    chkDone: {},
    visited: {},

    // Challenge state
    chalData: {},
    chalActionPassed: false,
    chalHintLevel: 0, // 0, 1, 2
    chalMultiSel: new Set(),

    feedbackMsg: '',
    feedbackTone: '',

    // "Wait until the apparatus is still, then judge" (C1)
    waiting: false
  };

  const els = {};
  const $ = (id) => document.getElementById(id);

  function currentInquiryCard() {
    return INQUIRY_CARDS[runtime.cardIdx] || INQUIRY_CARDS[0];
  }

  function currentStep() {
    const c = currentInquiryCard();
    return c.steps[runtime.stepIdx] || c.steps[0];
  }

  function currentChallenge() {
    return CHALLENGE_CARDS[runtime.chalIdx] || CHALLENGE_CARDS[0];
  }

  function currentOwner() {
    return makeOwnerKey(store.profile);
  }

  function getVisibleRecords() {
    const owner = currentOwner();
    return store.records.filter((r) => r.owner === owner || r.owner === '');
  }

  function getStepRecord(cardId, stepId) {
    const owner = currentOwner();
    return (
      store.records.find((r) => (r.owner === owner || r.owner === '') && r.cardId === cardId && r.stepId === stepId) ||
      null
    );
  }

  function claimUnattributedRecords(newOwner) {
    if (!newOwner) return;
    let changed = false;
    for (const r of store.records) {
      if (r.owner === '') {
        r.owner = newOwner;
        changed = true;
      }
    }
    if (store.learnSecByOwner['']) {
      store.learnSecByOwner[newOwner] = (store.learnSecByOwner[newOwner] || 0) + store.learnSecByOwner[''];
      delete store.learnSecByOwner[''];
      changed = true;
    }
    if (changed) saveStore(store);
  }

  function recordTaskSuccess(cardId, stepId, attempts) {
    const owner = currentOwner();
    let rec = store.records.find(
      (r) => (r.owner === owner || r.owner === '') && r.cardId === cardId && r.stepId === stepId
    );
    if (!rec) {
      rec = { cardId, stepId, attempts, completedAt: nowTimestamp(), owner };
      store.records.push(rec);
    } else {
      if (attempts < rec.attempts) rec.attempts = attempts;
      if (owner && rec.owner === '') rec.owner = owner;
    }
    saveStore(store);
  }

  function starInfo(attempts) {
    if (!attempts) return { symbol: '○', cls: 'none', label: '未完成' };
    if (attempts === 1) return { symbol: '★', cls: 'gold', label: '金星' };
    if (attempts === 2) return { symbol: '★', cls: 'silver', label: '銀星' };
    return { symbol: '●', cls: 'done', label: '完成' };
  }

  function totalTasksCount() {
    const inq = INQUIRY_CARDS.reduce((s, c) => s + c.steps.length, 0);
    return inq + CHALLENGE_CARDS.length;
  }

  /* ==================== Entering Inquiry Step / Challenge ==================== */

  function syncTopScenarioTab(scenarioKey) {
    document.querySelectorAll('.tab-btn').forEach((b) => {
      const active = b.dataset.scenario === scenarioKey;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
  }

  function applyContactLock(locked) {
    const chkContact = $('chk-allow-contact');
    if (!chkContact) return;
    if (locked) {
      ElectroLab.state.allowContact = false;
      chkContact.checked = false;
      chkContact.disabled = true;
    } else {
      chkContact.disabled = false;
      chkContact.checked = ElectroLab.state.allowContact;
    }
  }

  function enterInquiryStep(cardIdx, stepIdx, forceReset) {
    stopWaiting();
    runtime.mode = 'inquiry';
    runtime.cardIdx = cardIdx;
    runtime.stepIdx = stepIdx;
    runtime.selectedOpt = null;
    runtime.attemptsThisStep = 0;
    runtime.stepPassed = false;
    runtime.hintShown = false;
    runtime.chkDone = {};
    runtime.visited = {};
    runtime.feedbackMsg = '';
    runtime.feedbackTone = '';

    const card = currentInquiryCard();
    const step = currentStep();

    if (forceReset || step.reset || ElectroLab.state.scenario !== card.scenario) {
      syncTopScenarioTab(card.scenario);
      ElectroLab.physics.loadScenario(card.scenario);
    }

    if (step.id === '2-3') {
      const rod = ElectroLab.physics.getActiveRod();
      const s0 = ElectroLab.state.conductors[0];
      if (rod && s0) {
        const tip = ElectroLab.physics.getRodTip(rod);
        if (Math.hypot(tip.x - s0.x, tip.y - s0.y) < 220) runtime.visited.hadNearIn23 = true;
      }
    }
    if (step.id === '3-2') {
      const s0 = ElectroLab.state.conductors[0];
      if (s0 && ElectroLab.physics.getCharge(s0) <= -3) runtime.visited.hadGroundedNeg = true;
    }

    applyContactLock(!!step.lockContact);
    if (ElectroLab.ui.resetHistory) ElectroLab.ui.resetHistory(); // undo must not jump back into another scene
    if (ElectroLab.ui.resetEqStatus) ElectroLab.ui.resetEqStatus();
    ElectroLab.ui.syncAllUI();
    renderTaskUI();
  }

  function enterChallenge(chalIdx) {
    stopWaiting();
    runtime.mode = 'challenge';
    runtime.chalIdx = chalIdx;
    runtime.chalData = {};
    runtime.chalActionPassed = false;
    runtime.chalHintLevel = 0;
    runtime.chalMultiSel = new Set();
    runtime.attemptsThisStep = 0;
    runtime.stepPassed = false;
    runtime.visited = {};
    runtime.feedbackMsg = '';
    runtime.feedbackTone = '';

    const ch = currentChallenge();
    syncTopScenarioTab(ch.scenario);
    ch.setup(ElectroLab.state, runtime.chalData);
    applyContactLock(!!ch.lockContact);
    if (ElectroLab.ui.resetHistory) ElectroLab.ui.resetHistory();
    if (ElectroLab.ui.resetEqStatus) ElectroLab.ui.resetEqStatus();
    ElectroLab.ui.syncAllUI();
    renderTaskUI();
  }

  function expandTaskCard() {
    runtime.collapsed = false;
    if (runtime.mode === 'inquiry') enterInquiryStep(runtime.cardIdx, runtime.stepIdx, false);
    else enterChallenge(runtime.chalIdx);
  }

  function collapseTaskCard() {
    stopWaiting();
    runtime.collapsed = true;
    applyContactLock(false);
    renderTaskUI();
  }

  /* ==================== Locks & Release-Only Evaluation ==================== */

  function isPredictionLocked() {
    if (runtime.collapsed || runtime.mode !== 'inquiry') return false;
    const step = currentStep();
    return !!(step.opts && step.opts.length > 0 && runtime.selectedOpt === null);
  }

  function isChargeHidden() {
    if (runtime.collapsed || runtime.mode !== 'inquiry') return false;
    return !!currentStep().hideChargeTable && !runtime.stepPassed;
  }

  function updateLocks() {
    const lockEl = els.predictionLock;
    const chargeTableWrap = document.querySelector('.charge-table-wrap');
    const sidebar = document.querySelector('.sidebar');
    if (sidebar) sidebar.classList.toggle('predict-locked', isPredictionLocked());
    if (runtime.collapsed) {
      lockEl.classList.add('hidden');
      if (chargeTableWrap) chargeTableWrap.classList.remove('charge-table-masked');
      return;
    }

    if (runtime.mode === 'inquiry') {
      const step = currentStep();
      const needsPred = step.opts && step.opts.length > 0 && runtime.selectedOpt === null;
      lockEl.classList.toggle('hidden', !needsPred);
      if (chargeTableWrap) {
        chargeTableWrap.classList.toggle('charge-table-masked', !!step.hideChargeTable && !runtime.stepPassed);
      }
    } else {
      // Challenge mode: no prediction lock before action
      lockEl.classList.add('hidden');
      if (chargeTableWrap) chargeTableWrap.classList.remove('charge-table-masked');
    }
  }

  function uiSignature() {
    return JSON.stringify([runtime.chkDone, runtime.chalActionPassed, runtime.feedbackMsg, runtime.waiting]);
  }

  /**
   * Judge the current state. opts.final === false → an intermediate call while the apparatus is still
   * moving: only exploration history is recorded and stale errors are cleared — NO verdict, because a
   * transient value (e.g. a discharging rod passing through Q = 0) must never count as success.
   */
  function evaluateOnRelease(opts) {
    if (runtime.collapsed) return;
    const final = !opts || opts.final !== false;
    const before = uiSignature();
    const st = ElectroLab.state;

    // Shared exploration history flags
    if (st.frictionPair === 'fur-plastic') runtime.visited.switchedFur = true;
    if (st.viewMode === 'macro') runtime.visited.toggledMacro = true;

    if (runtime.mode === 'inquiry') {
      const step = currentStep();
      if (step.id === '2-3') {
        const rod = ElectroLab.physics.getActiveRod();
        const s0 = getSpheres(st)[0];
        if (rod && s0 && Math.hypot(ElectroLab.physics.getRodTip(rod).x - s0.x, ElectroLab.physics.getRodTip(rod).y - s0.y) < 205) {
          runtime.visited.hadNearIn23 = true;
        }
      }
      if (step.id === '3-2') {
        const s0 = getSpheres(st)[0];
        if (s0 && ElectroLab.physics.isConductorGrounded(s0, st.wires) && ElectroLab.physics.getCharge(s0) <= -3) {
          runtime.visited.hadGroundedNeg = true;
        }
      }

      if (final && step.chk && step.chk.length > 0) {
        for (const item of step.chk) {
          if (!runtime.chkDone[item.id] && item.test(st, runtime.visited)) {
            runtime.chkDone[item.id] = true;
          }
        }
      }
    } else {
      // Challenge Mode: track exploration & auto-check on release!
      const ch = currentChallenge();
      if (ch.id === 'B3' && st.conductors[0] && st.conductors[1]) {
        if (ElectroLab.physics.getConnectingWire(st.conductors[0].id, st.conductors[1].id, st.wires)) {
          runtime.visited.usedWireBetweenAB = true;
        }
      }

      if (!runtime.chalActionPassed) {
        if (final && ch.check(st, runtime.chalData, runtime.visited)) {
          runtime.chalActionPassed = true;
          runtime.feedbackTone = 'ok';
          runtime.feedbackMsg = '✓ 操作達標！請完成下方結論複選題即可過關。';
        } else if (final && ch.feedback) {
          const fb = ch.feedback(st, runtime.chalData, runtime.visited);
          runtime.feedbackMsg = fb || '';
          runtime.feedbackTone = fb ? 'err' : '';
        } else if (!final && runtime.feedbackTone === 'err') {
          // Don't leave a stale error on screen while things are still moving
          runtime.feedbackMsg = '';
          runtime.feedbackTone = '';
        }
      }
    }

    // Intermediate checks run every 150 ms: only re-render when something visible changed
    // (re-building the option buttons that often could swallow a tap on iPad)
    if (final || uiSignature() !== before) renderTaskUI();
  }

  let settleTimer = null;

  function stopWaiting() {
    if (settleTimer) {
      clearInterval(settleTimer);
      settleTimer = null;
    }
    runtime.waiting = false;
  }

  /**
   * Called on every release / button action. Charges keep flowing for a while after a release
   * (grounding a metal rod takes ~1.5 s), so judge again every 150 ms and give the final verdict
   * once the whole apparatus has been still for 0.45 s (max 6 s).
   */
  function evaluateWhenSettled() {
    if (runtime.collapsed) return;
    stopWaiting();
    runtime.waiting = true;
    evaluateOnRelease({ final: false });
    renderTaskUI(); // show the "⏳ waiting" line right away
    const started = performance.now();
    let ticks = 0;
    settleTimer = setInterval(() => {
      const st = ElectroLab.state;
      if (runtime.collapsed) {
        stopWaiting();
        return;
      }
      if (st.dragTarget || st.draftWire) {
        // A new gesture began: no verdict mid-drag; its own release restarts the wait
        stopWaiting();
        renderTaskUI();
        return;
      }
      // Same signal as the "✓ 已達靜電平衡" chip, so the verdict appears exactly when the chip does.
      // (≥ 2 ticks first, so motion started by this very release has a chance to register.)
      ticks += 1;
      if ((ticks >= 2 && ElectroLab.physics.isEquilibrium(st)) || performance.now() - started > 6000) {
        stopWaiting();
        evaluateOnRelease({ final: true });
      } else {
        evaluateOnRelease({ final: false });
      }
    }, 150);
  }

  function handleCheckSubmit() {
    if (runtime.mode === 'inquiry') {
      const card = currentInquiryCard();
      const step = currentStep();
      if (runtime.selectedOpt === null) return;
      runtime.attemptsThisStep += 1;

      if (runtime.selectedOpt === step.ans) {
        runtime.stepPassed = true;
        runtime.feedbackTone = 'ok';
        runtime.feedbackMsg =
          runtime.attemptsThisStep === 1
            ? '★ 答對了！獲得金星！'
            : runtime.attemptsThisStep === 2
            ? '★ 答對了！獲得銀星！'
            : '● 答對了！完成這一步！';
        recordTaskSuccess(card.id, step.id, runtime.attemptsThisStep);
      } else {
        runtime.feedbackTone = 'err';
        runtime.feedbackMsg = '預測還不對喔！再觀察一次實驗現象，重新選擇答案再試一次。';
      }
    } else {
      // Template B: Multi-select Conclusion Quiz
      const ch = currentChallenge();
      if (!runtime.chalActionPassed || runtime.chalMultiSel.size === 0) return;
      runtime.attemptsThisStep += 1;

      const selected = Array.from(runtime.chalMultiSel).sort((a, b) => a - b);
      const expected = ch.quiz.ans.slice().sort((a, b) => a - b);
      const match = selected.length === expected.length && selected.every((v, i) => v === expected[i]);

      if (match) {
        runtime.stepPassed = true;
        runtime.feedbackTone = 'ok';
        runtime.feedbackMsg =
          runtime.attemptsThisStep === 1
            ? '★ 挑戰成功！獲得金星！'
            : runtime.attemptsThisStep === 2
            ? '★ 挑戰成功！獲得銀星！'
            : '● 挑戰成功！';
        recordTaskSuccess('challenge', ch.id, runtime.attemptsThisStep);
      } else {
        runtime.feedbackTone = 'err';
        runtime.feedbackMsg = '結論題還不對喔（可能選錯，也可能漏選），請再檢查一次！';
      }
    }

    renderTaskUI();
  }

  /* ==================== Rendering Task Card UI ==================== */

  const WAITING_LI = '<li class="task-chk-item waiting"><span>⏳</span><span>電子還在移動，達到靜電平衡後自動判定…</span></li>';

  function renderTaskUI() {
    const visibleRecs = getVisibleRecords();
    const total = totalTasksCount();
    els.starSummary.textContent = '★ ' + visibleRecs.length + '/' + total;

    els.panel.classList.toggle('collapsed', runtime.collapsed);
    els.body.classList.toggle('hidden', runtime.collapsed);
    els.toggleBtn.setAttribute('aria-expanded', String(!runtime.collapsed));
    if (els.guidePanel) els.guidePanel.classList.toggle('hidden', !runtime.collapsed);

    updateLocks();
    if (runtime.collapsed) return;

    // Mode tabs
    els.modeBtns.forEach((b) => b.classList.toggle('active', b.dataset.mode === runtime.mode));

    if (runtime.mode === 'inquiry') {
      const card = currentInquiryCard();
      const step = currentStep();

      els.cardTabs.innerHTML = INQUIRY_CARDS.map(
        (c, i) =>
          '<button type="button" class="task-card-tab' +
          (i === runtime.cardIdx ? ' active' : '') +
          '" data-idx="' + i + '">' + c.shortTitle + '</button>'
      ).join('');

      els.stepDots.classList.remove('hidden');
      els.stepDots.innerHTML = card.steps
        .map((s, i) => {
          const rec = getStepRecord(card.id, s.id);
          const st = starInfo(rec ? rec.attempts : 0);
          return (
            '<button type="button" class="step-dot-btn ' +
            st.cls +
            (i === runtime.stepIdx ? ' current' : '') +
            '" data-sidx="' + i + '" title="' + s.title + '（' + st.label + '）">' +
            st.symbol +
            '</button>'
          );
        })
        .join('');

      els.stepTitle.textContent = step.title;
      els.todoBox.textContent = step.todo;
      els.predictBox.classList.remove('hidden');
      els.qEl.textContent = step.q;

      els.optsEl.innerHTML = step.opts
        .map((optText, i) => {
          const isSel = runtime.selectedOpt === i;
          const isCorrectShown = runtime.stepPassed && i === step.ans;
          return (
            '<button type="button" class="task-opt-btn' +
            (isSel ? ' selected' : '') +
            (isCorrectShown ? ' correct' : '') +
            '" data-oidx="' + i + '">' + optText + '</button>'
          );
        })
        .join('');

      if (step.chk && step.chk.length > 0) {
        els.chkList.classList.remove('hidden');
        const allDone = step.chk.every((c) => runtime.chkDone[c.id]);
        els.chkList.innerHTML =
          step.chk
            .map((c) => {
              const done = !!runtime.chkDone[c.id];
              return (
                '<li class="task-chk-item' + (done ? ' done' : '') + '">' +
                '<span>' + (done ? '☑' : '☐') + '</span><span>' + c.label + '</span></li>'
              );
            })
            .join('') +
          (runtime.waiting && !allDone ? WAITING_LI : '');
      } else {
        els.chkList.classList.add('hidden');
      }

      els.btnHint.textContent = runtime.hintShown ? '💡 隱藏提示' : '💡 需要提示？';
      els.hintBox.classList.toggle('hidden', !runtime.hintShown);
      els.hintBox.textContent = step.hint || '';

      els.btnCheck.textContent = '我觀察好了，看結果';
      els.btnCheck.disabled = runtime.selectedOpt === null || runtime.stepPassed;
      const hasNext = runtime.stepIdx < card.steps.length - 1 || runtime.cardIdx < INQUIRY_CARDS.length - 1;
      els.btnNext.classList.toggle('hidden', !runtime.stepPassed || !hasNext);
      els.btnNext.textContent = runtime.stepIdx === card.steps.length - 1 ? '下一張卡 →' : '下一步 →';

      els.explain.classList.toggle('hidden', !runtime.stepPassed);
      if (runtime.stepPassed) els.explain.innerHTML = step.ex;
    } else {
      // Challenge Card Mode (Template B)
      const ch = currentChallenge();

      els.cardTabs.innerHTML = CHALLENGE_CARDS.map((c, i) => {
        const rec = getStepRecord('challenge', c.id);
        const st = starInfo(rec ? rec.attempts : 0);
        return (
          '<button type="button" class="task-card-tab' +
          (i === runtime.chalIdx ? ' active' : '') +
          '" data-idx="' + i + '">' + st.symbol + ' ' + c.shortTitle + '</button>'
        );
      }).join('');

      els.stepDots.classList.add('hidden');
      els.stepTitle.textContent = ch.title;
      els.todoBox.textContent = '🎯 挑戰目標：' + ch.goal;

      // Action status pill
      els.chkList.classList.remove('hidden');
      els.chkList.innerHTML =
        '<li class="task-chk-item' + (runtime.chalActionPassed ? ' done' : '') + '">' +
        '<span>' + (runtime.chalActionPassed ? '☑' : '☐') + '</span>' +
        '<span>' + (runtime.chalActionPassed ? '實作條件已達成（放開自動判定通過）' : '請動手操作，放開後將自動判定是否達標') + '</span>' +
        '</li>' +
        (runtime.waiting && !runtime.chalActionPassed ? WAITING_LI : '');

      // Show Conclusion Multi-Select Quiz ONLY after action goal is passed!
      els.predictBox.classList.toggle('hidden', !runtime.chalActionPassed);
      if (runtime.chalActionPassed) {
        els.qEl.textContent = ch.quiz.q + '（複選）';
        els.optsEl.innerHTML = ch.quiz.opts
          .map((optText, i) => {
            const isSel = runtime.chalMultiSel.has(i);
            const isCorrectShown = runtime.stepPassed && ch.quiz.ans.includes(i);
            return (
              '<button type="button" class="task-opt-btn' +
              (isSel ? ' multi-selected' : '') +
              (isCorrectShown ? ' correct' : '') +
              '" data-oidx="' + i + '">' + (isSel ? '☑ ' : '☐ ') + optText + '</button>'
            );
          })
          .join('');
      }

      // 2-Layer Hint button
      els.btnHint.textContent = '💡 提示（' + runtime.chalHintLevel + '/2）';
      els.hintBox.classList.toggle('hidden', runtime.chalHintLevel === 0);
      if (runtime.chalHintLevel > 0) {
        els.hintBox.innerHTML = ch.hints.slice(0, runtime.chalHintLevel).join('<br>');
      }

      els.btnCheck.textContent = '送出結論答案';
      els.btnCheck.disabled = !runtime.chalActionPassed || runtime.chalMultiSel.size === 0 || runtime.stepPassed;

      const hasNextChal = runtime.chalIdx < CHALLENGE_CARDS.length - 1;
      els.btnNext.classList.toggle('hidden', !runtime.stepPassed || !hasNextChal);
      els.btnNext.textContent = '下一關挑戰 →';

      els.explain.classList.toggle('hidden', !runtime.stepPassed);
      if (runtime.stepPassed) els.explain.innerHTML = ch.explain;
    }

    if (runtime.feedbackMsg) {
      els.feedback.classList.remove('hidden');
      els.feedback.className = 'task-feedback ' + runtime.feedbackTone;
      els.feedback.textContent = runtime.feedbackMsg;
    } else {
      els.feedback.classList.add('hidden');
    }
  }

  /* ==================== Records, Transfer Code (EL1.) & PNG Certificate ==================== */

  function computeCertVerifyCode(cls, seat, name, completedAt, goldCount) {
    const payload = [cls.trim(), seat.trim(), name.trim(), completedAt.trim(), String(goldCount)].join('|');
    return fnvHashHex('EL-CERT-V1:' + payload);
  }

  function renderRecordsModal() {
    els.recClass.value = store.profile.cls || '';
    els.recSeat.value = store.profile.seat || '';
    els.recName.value = store.profile.name || '';

    const owner = currentOwner();
    const recs = getVisibleRecords();
    const total = totalTasksCount();
    const gold = recs.filter((r) => r.attempts === 1).length;
    const silver = recs.filter((r) => r.attempts === 2).length;
    const sec = (store.learnSecByOwner[owner] || 0) + (owner ? store.learnSecByOwner[''] || 0 : 0);

    els.recStatsRow.innerHTML =
      '<span class="rec-stat-chip">完成進度：' + recs.length + ' / ' + total + '</span>' +
      '<span class="rec-stat-chip">★ 金星：' + gold + '</span>' +
      '<span class="rec-stat-chip">★ 銀星：' + silver + '</span>' +
      '<span class="rec-stat-chip">學習時間：' + formatDuration(sec) + '</span>';

    const rows = [];
    for (const c of INQUIRY_CARDS) {
      for (const s of c.steps) {
        const rec = getStepRecord(c.id, s.id);
        const st = starInfo(rec ? rec.attempts : 0);
        rows.push(
          '<div class="rec-list-row"><span>' + s.title + '</span><span><strong>' + st.symbol + ' ' + st.label + '</strong>' + (rec ? ' · ' + rec.completedAt : '') + '</span></div>'
        );
      }
    }
    for (const ch of CHALLENGE_CARDS) {
      const rec = getStepRecord('challenge', ch.id);
      const st = starInfo(rec ? rec.attempts : 0);
      rows.push(
        '<div class="rec-list-row"><span>[挑戰] ' + ch.title + '</span><span><strong>' + st.symbol + ' ' + st.label + '</strong>' + (rec ? ' · ' + rec.completedAt : '') + '</span></div>'
      );
    }
    els.recListWrap.innerHTML = rows.join('');
  }

  function showCodeMsg(msg, tone) {
    els.recCodeMsg.classList.remove('hidden');
    els.recCodeMsg.className = 'rec-msg ' + (tone || '');
    els.recCodeMsg.textContent = msg;
  }

  const CARD_ORDER = ['card1', 'card2', 'card3', 'card4', 'card5', 'challenge'];

  function generateTransferCode() {
    const { cls, seat, name } = store.profile;
    if (!cls.trim() || !seat.trim() || !name.trim()) {
      showCodeMsg('請先填寫「班級、座號、姓名」才能產生換機碼。', 'err');
      return;
    }
    const owner = makeOwnerKey(store.profile);
    claimUnattributedRecords(owner);

    const recs = getVisibleRecords().map((r) => [
      CARD_ORDER.indexOf(r.cardId),
      r.stepId,
      r.attempts,
      r.completedAt
    ]);
    const payloadObj = {
      p: [cls.trim(), seat.trim(), name.trim()],
      t: Math.floor(store.learnSecByOwner[owner] || 0),
      r: recs
    };
    const b64 = toBase64Url(JSON.stringify(payloadObj));
    const chk = fnvHashHex('EL1-CHK:' + b64).slice(0, 6);
    const code = 'EL1.' + b64 + '.' + chk;

    els.recCodeInput.value = code;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    showCodeMsg('已產生並自動複製換機碼：' + code, 'ok');
    renderRecordsModal();
  }

  function importTransferCode() {
    const raw = (els.recCodeInput.value || '').trim();
    if (!raw.startsWith('EL1.')) {
      showCodeMsg('換機碼格式錯誤（必須以 EL1. 開頭）。', 'err');
      return;
    }
    const parts = raw.split('.');
    if (parts.length !== 3) {
      showCodeMsg('換機碼不完整或被修改，無法接續。', 'err');
      return;
    }
    const b64 = parts[1];
    const chk = parts[2];
    if (fnvHashHex('EL1-CHK:' + b64).slice(0, 6) !== chk) {
      showCodeMsg('換機碼檢查碼不符（可能打錯字或被修改），已拒絕接續。', 'err');
      return;
    }

    let data;
    try {
      data = JSON.parse(fromBase64Url(b64));
    } catch (_) {
      showCodeMsg('換機碼解析失敗，請確認內容完整。', 'err');
      return;
    }

    const [inCls, inSeat, inName] = data.p || ['', '', ''];
    const inOwner = makeOwnerKey({ cls: inCls, seat: inSeat, name: inName });
    const curOwner = currentOwner();

    if (curOwner && curOwner !== inOwner) {
      showCodeMsg('這組換機碼屬於「' + inCls + ' ' + inSeat + '號 ' + inName + '」，與目前同學不符，不會接續。', 'err');
      return;
    }
    if (!curOwner) store.profile = { cls: inCls, seat: inSeat, name: inName };

    for (const entry of data.r || []) {
      const cardId = CARD_ORDER[entry[0]];
      if (!cardId) continue;
      const stepId = entry[1];
      const att = Number(entry[2]) || 1;
      const ts = entry[3] || nowTimestamp();
      const existing = store.records.find(
        (r) => r.owner === inOwner && r.cardId === cardId && r.stepId === stepId
      );
      if (!existing) {
        store.records.push({ cardId, stepId, attempts: att, completedAt: ts, owner: inOwner });
      } else if (att < existing.attempts) {
        existing.attempts = att;
      }
    }
    store.learnSecByOwner[inOwner] = Math.max(store.learnSecByOwner[inOwner] || 0, Number(data.t) || 0);
    saveStore(store);

    showCodeMsg('已成功接續「' + inName + '」的學習進度！', 'ok');
    renderRecordsModal();
    renderTaskUI();
  }

  function generateCertificatePNG() {
    const { cls, seat, name } = store.profile;
    if (!cls.trim() || !seat.trim() || !name.trim()) {
      showCodeMsg('請先填寫「班級、座號、姓名」才能領取證書。', 'err');
      return;
    }
    const owner = makeOwnerKey(store.profile);
    claimUnattributedRecords(owner);

    const recs = getVisibleRecords();
    const total = totalTasksCount();
    if (recs.length < total) {
      showCodeMsg('需完成全部 ' + total + ' 項任務（探究步驟＋挑戰任務）才能領取總證書（目前 ' + recs.length + '/' + total + '）。', 'err');
      return;
    }

    const gold = recs.filter((r) => r.attempts === 1).length;
    const silver = recs.filter((r) => r.attempts === 2).length;
    const sec = store.learnSecByOwner[owner] || 0;
    const completedAt = recs.reduce((max, r) => (r.completedAt > max ? r.completedAt : max), recs[0].completedAt);
    const verifyCode = computeCertVerifyCode(cls, seat, name, completedAt, gold);

    const cv = document.createElement('canvas');
    cv.width = 920;
    cv.height = 640;
    const c = cv.getContext('2d');

    c.fillStyle = '#f8fafc';
    c.fillRect(0, 0, cv.width, cv.height);
    c.strokeStyle = '#2563eb';
    c.lineWidth = 10;
    c.strokeRect(18, 18, cv.width - 36, cv.height - 36);
    c.strokeStyle = '#93c5fd';
    c.lineWidth = 2;
    c.strokeRect(32, 32, cv.width - 64, cv.height - 64);

    c.fillStyle = '#0f172a';
    c.textAlign = 'center';
    c.font = '700 30px "Noto Sans TC", sans-serif';
    c.fillText('⚡ 靜電現象互動實驗室・學習完成總證書', cv.width / 2, 92);

    c.fillStyle = '#2563eb';
    c.font = '700 26px "Noto Sans TC", sans-serif';
    c.fillText(cls + ' 班　' + seat + ' 號　' + name, cv.width / 2, 148);

    c.fillStyle = '#334155';
    c.font = '500 17px "Noto Sans TC", sans-serif';
    c.fillText('已完成全部探究步驟卡（5 張）與挑戰任務卡（5 關），共 ' + total + ' 項任務', cv.width / 2, 188);

    let y = 236;
    c.font = '600 16.5px "Noto Sans TC", sans-serif';
    for (const card of INQUIRY_CARDS) {
      const stars = card.steps
        .map((s) => starInfo((getStepRecord(card.id, s.id) || {}).attempts || 0).symbol)
        .join(' ');
      c.fillStyle = '#0f172a';
      c.fillText(card.title + '：  ' + stars, cv.width / 2, y);
      y += 32;
    }
    const chalStars = CHALLENGE_CARDS.map((ch) => starInfo((getStepRecord('challenge', ch.id) || {}).attempts || 0).symbol).join(' ');
    c.fillText('挑戰任務卡（B1～B5）：  ' + chalStars, cv.width / 2, y + 6);

    c.fillStyle = '#475569';
    c.font = '600 17px "Noto Sans TC", sans-serif';
    c.fillText('金星數：' + gold + '　｜　銀星數：' + silver + '　｜　學習時間：' + formatDuration(sec), cv.width / 2, 476);

    c.font = '500 15px "Noto Sans TC", sans-serif';
    c.fillText('完成時間：' + completedAt, cv.width / 2, 520);

    c.fillStyle = '#0f172a';
    c.font = '700 18px ui-monospace, monospace';
    c.fillText('驗證碼：' + verifyCode, cv.width / 2, 566);

    const url = cv.toDataURL('image/png');
    els.certImg.src = url;
    els.certDownload.href = url;
    els.certPreview.classList.remove('hidden');
    showCodeMsg('總證書已產生！驗證碼：' + verifyCode, 'ok');
  }

  function runTeacherVerify() {
    const cls = $('ver-class').value;
    const seat = $('ver-seat').value;
    const name = $('ver-name').value;
    const time = $('ver-time').value;
    const gold = $('ver-gold').value;
    const code = ($('ver-code').value || '').trim().toUpperCase();

    const expected = computeCertVerifyCode(cls, seat, name, time, gold);
    const ok = code === expected;
    els.verMsg.classList.remove('hidden');
    els.verMsg.className = 'rec-msg ' + (ok ? 'ok' : 'err');
    els.verMsg.textContent = ok
      ? '✓ 驗證通過！證書資料與驗證碼完全一致。'
      : '✕ 驗證失敗！資料可能曾被修改或輸入有誤。';
  }

  /* ==================== Init & Events ==================== */

  function initTasks() {
    els.panel = $('task-card-panel');
    els.toggleBtn = $('btn-toggle-task-card');
    els.starSummary = $('task-star-summary');
    els.body = $('task-card-body');
    els.modeBtns = Array.from(document.querySelectorAll('#task-mode-tabs .task-mode-btn'));
    els.cardTabs = $('task-card-tabs');
    els.stepDots = $('task-step-dots');
    els.stepTitle = $('task-step-title');
    els.btnResetStep = $('btn-task-reset-step');
    els.btnExit = $('btn-task-exit');
    els.todoBox = $('task-todo-box');
    els.predictBox = $('task-predict-box');
    els.qEl = $('task-q');
    els.optsEl = $('task-opts');
    els.chkList = $('task-chk-list');
    els.btnHint = $('btn-task-hint');
    els.hintBox = $('task-hint-box');
    els.btnCheck = $('btn-task-check');
    els.btnNext = $('btn-task-next');
    els.feedback = $('task-feedback');
    els.explain = $('task-explain');
    els.predictionLock = $('prediction-lock');
    els.guidePanel = $('guide-panel');

    // Modal elements
    els.modal = $('records-modal');
    els.btnOpenRec = $('btn-open-records');
    els.btnCloseRec = $('btn-close-records');
    els.recClass = $('rec-class');
    els.recSeat = $('rec-seat');
    els.recName = $('rec-name');
    els.recStatsRow = $('rec-stats-row');
    els.recListWrap = $('rec-list-wrap');
    els.btnGenCode = $('btn-gen-code');
    els.recCodeInput = $('rec-code-input');
    els.btnImportCode = $('btn-import-code');
    els.recCodeMsg = $('rec-code-msg');
    els.btnGenCert = $('btn-gen-cert');
    els.certPreview = $('cert-preview');
    els.certImg = $('cert-img');
    els.certDownload = $('cert-download');
    els.btnToggleVerify = $('btn-toggle-verify');
    els.verifyBox = $('verify-box');
    els.btnRunVerify = $('btn-run-verify');
    els.verMsg = $('ver-msg');
    els.btnClearMy = $('btn-clear-my-rec');
    els.btnClearAll = $('btn-clear-all-rec');

    els.toggleBtn.addEventListener('click', () => {
      if (runtime.collapsed) expandTaskCard();
      else collapseTaskCard();
    });
    els.btnExit.addEventListener('click', collapseTaskCard);

    els.btnResetStep.addEventListener('click', () => {
      if (runtime.mode === 'inquiry') enterInquiryStep(runtime.cardIdx, runtime.stepIdx, true);
      else enterChallenge(runtime.chalIdx);
    });

    // Mode tabs (Inquiry vs Challenge)
    els.modeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.mode === 'inquiry') enterInquiryStep(runtime.cardIdx, 0, true);
        else enterChallenge(runtime.chalIdx);
      });
    });

    // Card selector click
    els.cardTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('.task-card-tab');
      if (!btn) return;
      const idx = Number(btn.dataset.idx);
      if (runtime.mode === 'inquiry') enterInquiryStep(idx, 0, true);
      else enterChallenge(idx);
    });

    // Step dots click
    els.stepDots.addEventListener('click', (e) => {
      const btn = e.target.closest('.step-dot-btn');
      if (!btn) return;
      enterInquiryStep(runtime.cardIdx, Number(btn.dataset.sidx), false);
    });

    // Options click (Single-select in Inquiry; Multi-select in Challenge!)
    els.optsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('.task-opt-btn');
      if (!btn || runtime.stepPassed) return;
      const oidx = Number(btn.dataset.oidx);
      if (runtime.mode === 'inquiry') {
        runtime.selectedOpt = oidx;
        runtime.feedbackMsg = '';
      } else {
        if (runtime.chalMultiSel.has(oidx)) runtime.chalMultiSel.delete(oidx);
        else runtime.chalMultiSel.add(oidx);
        runtime.feedbackMsg = '';
      }
      renderTaskUI();
    });

    els.btnHint.addEventListener('click', () => {
      if (runtime.mode === 'inquiry') {
        runtime.hintShown = !runtime.hintShown;
      } else {
        runtime.chalHintLevel = (runtime.chalHintLevel + 1) % 3;
      }
      renderTaskUI();
    });

    els.btnCheck.addEventListener('click', handleCheckSubmit);

    els.btnNext.addEventListener('click', () => {
      if (runtime.mode === 'inquiry') {
        const card = currentInquiryCard();
        if (runtime.stepIdx < card.steps.length - 1) enterInquiryStep(runtime.cardIdx, runtime.stepIdx + 1, false);
        else if (runtime.cardIdx < INQUIRY_CARDS.length - 1) enterInquiryStep(runtime.cardIdx + 1, 0, true);
      } else if (runtime.chalIdx < CHALLENGE_CARDS.length - 1) {
        enterChallenge(runtime.chalIdx + 1);
      }
    });

    // Records modal
    els.btnOpenRec.addEventListener('click', () => {
      els.recCodeMsg.classList.add('hidden');
      els.certPreview.classList.add('hidden');
      renderRecordsModal();
      els.modal.classList.remove('hidden');
    });
    els.btnCloseRec.addEventListener('click', () => els.modal.classList.add('hidden'));
    els.modal.addEventListener('click', (e) => {
      if (e.target === els.modal) els.modal.classList.add('hidden');
    });

    const onProfileEdit = () => {
      store.profile.cls = els.recClass.value;
      store.profile.seat = els.recSeat.value;
      store.profile.name = els.recName.value;
      saveStore(store);
      renderRecordsModal();
      renderTaskUI();
    };
    els.recClass.addEventListener('input', onProfileEdit);
    els.recSeat.addEventListener('input', onProfileEdit);
    els.recName.addEventListener('input', onProfileEdit);

    els.btnGenCode.addEventListener('click', generateTransferCode);
    els.btnImportCode.addEventListener('click', importTransferCode);
    els.btnGenCert.addEventListener('click', generateCertificatePNG);
    els.btnToggleVerify.addEventListener('click', () => els.verifyBox.classList.toggle('hidden'));
    els.btnRunVerify.addEventListener('click', runTeacherVerify);

    els.btnClearMy.addEventListener('click', () => {
      if (!confirm('確定要清除目前同學的任務紀錄嗎？')) return;
      const owner = currentOwner();
      store.records = store.records.filter((r) => r.owner !== owner && r.owner !== '');
      delete store.learnSecByOwner[owner];
      delete store.learnSecByOwner[''];
      saveStore(store);
      renderRecordsModal();
      renderTaskUI();
    });

    els.btnClearAll.addEventListener('click', () => {
      if (!confirm('老師確認：確定要清除這台裝置上所有同學的任務紀錄嗎？')) return;
      store.records = [];
      store.learnSecByOwner = {};
      store.profile = { cls: '', seat: '', name: '' };
      saveStore(store);
      renderRecordsModal();
      renderTaskUI();
    });

    let unsavedSec = 0;
    setInterval(() => {
      if (!runtime.collapsed && document.visibilityState === 'visible') {
        const owner = currentOwner();
        store.learnSecByOwner[owner] = (store.learnSecByOwner[owner] || 0) + 1;
        unsavedSec += 1;
        if (unsavedSec >= 10) {
          unsavedSec = 0;
          saveStore(store);
        }
      }
    }, 1000);
    const flushLearnTime = () => {
      if (unsavedSec > 0) {
        unsavedSec = 0;
        saveStore(store);
      }
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushLearnTime();
    });
    window.addEventListener('pagehide', flushLearnTime);

    // URL hash direct open (#card1..#card5, #challenge1..#challenge5)
    const hash = (window.location.hash || '').toLowerCase();
    const mCard = hash.match(/^#card(\d+)$/);
    const mChal = hash.match(/^#challenge(\d+)$/);
    if (mCard) {
      const idx = Number(mCard[1]) - 1;
      if (idx >= 0 && idx < INQUIRY_CARDS.length) {
        runtime.collapsed = false;
        enterInquiryStep(idx, 0, true);
        return;
      }
    } else if (mChal) {
      const idx = Number(mChal[1]) - 1;
      if (idx >= 0 && idx < CHALLENGE_CARDS.length) {
        runtime.collapsed = false;
        enterChallenge(idx);
        return;
      }
    }

    renderTaskUI();
  }

  ElectroLab.tasks = {
    initTasks: initTasks,
    evaluateOnRelease: evaluateOnRelease,
    evaluateWhenSettled: evaluateWhenSettled,
    isPredictionLocked: isPredictionLocked,
    isChargeHidden: isChargeHidden,
    collapseTaskCard: collapseTaskCard,
    expandTaskCard: expandTaskCard,
    getState: () => ({
      collapsed: runtime.collapsed,
      mode: runtime.mode,
      cardId: runtime.mode === 'inquiry' ? currentInquiryCard().id : currentChallenge().id,
      stepId: runtime.mode === 'inquiry' ? currentStep().id : currentChallenge().id,
      chalActionPassed: runtime.chalActionPassed,
      stepPassed: runtime.stepPassed
    })
  };
})(window);
