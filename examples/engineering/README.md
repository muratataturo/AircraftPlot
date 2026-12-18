# Creative Mode · 工学解析の実験例

[IAEA のギャラリー](https://muratataturo.github.io/IAEA/examples/?lang=ja) · [AircraftPlot のギャラリー](https://muratataturo.github.io/AircraftPlot/examples/?lang=ja) · [5機のJSON・CSV・VTKと600案の比較表を一括保存](https://muratataturo.github.io/IAEA/examples/engineering/engineering-examples.zip) · [計算式・適用範囲・検証](https://github.com/muratataturo/IAEA/blob/master/ENGINEERING.md)

リンクを開き、「基準に追加」を押してから条件を変更してください。スマートフォンは「条件を編集」で入力に切り替えます。各行の数値は初期の機体に `conditions.json` の上書き値を加えた例です。材料、セル、熱伝達などは学習用の仮定です。実機の設計値や安全性を示すものではありません。

| 試すこと | IAEA | AircraftPlot | 変更と観察 |
| --- | --- | --- | --- |
| ボックス翼の降伏と除荷 | [開く](https://muratataturo.github.io/IAEA/?creative=box&show=engineering&module=plasticity&preset=box&lang=ja) | [開く](https://muratataturo.github.io/AircraftPlot/?creative=box&show=engineering&module=plasticity&preset=box&lang=ja) | 曲げモーメント倍率1.5で塑性を経験した面積は約43.2%。「元の荷重」でゼロに戻り、除荷後の曲率も変わります。倍率は最も曲げ応力の高い断面だけに適用します。 |
| 翼胴一体機の桁のたわみ | [開く](https://muratataturo.github.io/IAEA/?creative=bwb&show=engineering&module=structure&preset=bwb&lang=ja) | [開く](https://muratataturo.github.io/AircraftPlot/?creative=bwb&show=engineering&module=structure&preset=bwb&lang=ja) | 荷重倍数1.5、翼弦比例の揚力、桁の慣性荷重ありで約651.52 mm。荷重倍数を1にすると約434.35 mm。主翼を等価な片持ち梁とする近似です。 |
| eVTOL の電池と総質量 | [開く](https://muratataturo.github.io/IAEA/?creative=evlift&show=engineering&module=battery&preset=evlift&lang=ja) | [開く](https://muratataturo.github.io/AircraftPlot/?creative=evlift&show=engineering&module=battery&preset=evlift&lang=ja) | 元の総質量での電池は999.34 kg。電池以外を2,700 kgに固定して反復すると電池909.56 kg、総質量3,609.56 kg。「この総質量で機体を再解析」で熱・応力の変化も比較できます。 |
| 太陽電池機の放熱と熱応力 | [開く](https://muratataturo.github.io/IAEA/?creative=solar&show=engineering&module=thermal&preset=solar&lang=ja) | [開く](https://muratataturo.github.io/AircraftPlot/?creative=solar&show=engineering&module=thermal&preset=solar&lang=ja) | UAを0.025から0.05 W/Kにすると、最高温度が79.04から64.30 °Cに下がります。「熱応力」で拘束率を変え、温度が同じでも応力が変わることを確かめます。 |
| 水素機を仮想的に電動化 | [開く](https://muratataturo.github.io/IAEA/?creative=freya&show=engineering&module=battery&preset=freya&lang=ja) | [開く](https://muratataturo.github.io/AircraftPlot/?creative=freya&show=engineering&module=battery&preset=freya&lang=ja) | 変換効率88%と仮定すると電池は824.6 kg。動力の設定を「現在の機体」に戻すと、水素消費に対して電池の候補は提示されません。水素タンクや燃料電池の設計は対象外です。 |

「構造解析」では桁の3D表示を回転させ、圧縮側と引張側を確認できます。ZIPの各VTKには、1次元梁から換算した変位と応力を含めています。画面上の拡大倍率は掛けていません。区間を自分で指定する例は `duty.json` です。

## 4案の翼の比較

[IAEA](https://muratataturo.github.io/IAEA/?creative=box&lang=ja&show=engineering&module=structure&compare=table6) または [AircraftPlot](https://muratataturo.github.io/AircraftPlot/?creative=box&lang=ja&show=engineering&module=structure&compare=table6) で、[Xu ほかのTable 6](https://doi.org/10.3390/aerospace13111060) の600案から翼幅24.05 m以下、揚抗比15以上に絞った4案を開けます。[全600案の工学解析CSV](https://muratataturo.github.io/IAEA/examples/engineering/box-600-engineering.csv) は各案の初期仮定で計算しています。

| テーパー比 | 翼根の仮定板厚 mm | 最大弾性曲げ応力 MPa | 翼端たわみ mm | 半翼長に対する割合 |
| ---: | ---: | ---: | ---: | ---: |
| 0.45 | 15.888 | 146.14 | 1,074.77 | 8.94% |
| 0.50 | 15.520 | 160.41 | 1,141.76 | 9.49% |
| 0.55 | 15.150 | 175.74 | 1,215.30 | 10.11% |
| 0.60 | 14.781 | 192.18 | 1,295.27 | 10.77% |

各案で初期板厚が異なります。板厚を明示的に入力し「編集中の解析条件を全案に適用」を選ぶと、同じ翼根板厚で再比較できます。後半の2案は小変形の仮定に注意が必要です。これらは追加の梁モデルによる計算で、原論文の測定結果ではありません。

## English

[Try IAEA](https://muratataturo.github.io/IAEA/examples/?lang=en) or [AircraftPlot](https://muratataturo.github.io/AircraftPlot/examples/?lang=en) and choose **Engineering**. The five cases explore yielding and unloading, wing deflection, gross mass closure, component cooling and a hypothetical electric conversion. Use **Pin inputs** before editing. The [matched wing comparison](https://muratataturo.github.io/IAEA/?creative=box&lang=en&show=engineering&module=structure&compare=table6) starts with four tapers. The last two exceed the small-deflection warning threshold in this simplified model.

The downloaded JSON files open in either app. The CSV files contain series indexed by `table` and `index`. The 600-row file contains one summary per design. See [the model guide](https://github.com/muratataturo/IAEA/blob/master/ENGINEERING.md) for assumptions and validation. Educational scenarios only. Exclude these results from manufacturing, flight, certification and safety decisions.
