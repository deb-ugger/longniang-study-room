import path from "path"
import manifest from "../src/manifest"
import generateOption from "./rspack.common"

manifest.name = "龙娘自习室 Safari Dev"

const options = generateOption({
    outputPath: path.join(__dirname, '..', 'dist_dev_safari'),
    manifest,
    mode: "development",
})

export default options